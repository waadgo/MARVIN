"""Patch jsfive 0.4.2 (HDF5 reader) so it reads MINC 2 files written by libminc.

Licence: jsfive (published by NIST) states that it is in the public domain (licenses/jsfive.txt), but it is a port of
pyfive, whose BSD 3-Clause licence (licenses/pyfive_BSD-3.txt) asks that its copyright notice,
conditions and disclaimer travel with every copy. The patched copy therefore starts with a header
comment that names both licences and says that the file was modified for MARVIN (MARVIN 1.0, F3).

libminc creates every object with H5Pset_attr_phase_change(0, 0): all attributes are stored
densely (fractal heap + version-2 B-tree) and every object header carries the phase-change
flag. jsfive 0.4.2 rejects that flag and never reads dense attributes. It also assembles
chunked and contiguous datasets voxel by voxel into a plain JS Array, which is slow and
needs ~8 bytes per voxel.

Patches (each must match exactly once):
  1. object header v2: skip the 4 phase-change bytes instead of failing
  2. attributes: read dense attribute storage (Attribute Info message, type 21)
     and attribute message version 2
  3. chunked numeric datasets: copy whole chunk rows into a typed array
  4. contiguous numeric datasets: typed-array copy
"""

import hashlib

SRC = "vendor/jsfive-0.4.2-hdf5.js"
SHA256 = "d2d8055ebd89e9e3ed2a0c3350809a7dc374a6b4fd2c26633c4099aa6d1b0bc8"


def _sub(s, old, new, what):
    n = s.count(old)
    if n != 1:
        raise SystemExit(f"jsfive patch '{what}': expected 1 match, found {n}")
    return s.replace(old, new)


TYPED = """
  // MARVIN patch: typed-array output for numeric datasets
  var DP_TYPED = { getUint8: Uint8Array, getInt8: Int8Array, getUint16: Uint16Array, getInt16: Int16Array,
    getUint32: Uint32Array, getInt32: Int32Array, getFloat32: Float32Array, getFloat64: Float64Array };
  var DP_LITTLE_HOST = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
"""


def patched_source():
    raw = open(SRC, "rb").read()
    if hashlib.sha256(raw).hexdigest() != SHA256:
        raise SystemExit("vendor/jsfive-0.4.2-hdf5.js is not the expected file")
    s = raw.decode("utf-8")

    # 1. phase-change flag (bit 4) in version-2 object headers: two 16-bit counts follow the times
    s = _sub(
        s,
        """      assert((header.get("flags") & 16) == 0);
      if (header.get("flags") & 32) {
        let times = struct.unpack_from("<4I", buf, offset);
        offset += 16;
        header.set("access_time", times[0]);
        header.set("modification_time", times[1]);
        header.set("change_time", times[2]);
        header.set("birth_time", times[3]);
      }
""",
        """      if (header.get("flags") & 32) {
        let times = struct.unpack_from("<4I", buf, offset);
        offset += 16;
        header.set("access_time", times[0]);
        header.set("modification_time", times[1]);
        header.set("change_time", times[2]);
        header.set("birth_time", times[3]);
      }
      if (header.get("flags") & 16) offset += 4; // MARVIN patch: max compact / min dense attribute counts
""",
        "phase change",
    )

    # 2a. unpack_attribute reads from any buffer (heap objects) and accepts message version 2
    a = s.index("    unpack_attribute(offset) {")
    b = s.index("    determine_data_shape(buf, offset) {", a)
    body = s[a:b]
    body = body.replace("this.fh", "buf")
    body = body.replace("    unpack_attribute(offset) {", "    unpack_attribute(offset, buf = this.fh) {", 1)
    body = _sub(
        body,
        """      } else if (version == 3) {""",
        """      } else if (version == 2) {
        attr_map = _unpack_struct_from(ATTR_MSG_HEADER_V1, buf, offset);
        offset += ATTR_MSG_HEADER_V1_SIZE;
        padding_multiple = 1;
      } else if (version == 3) {""",
        "attribute v2",
    )
    s = s[:a] + body + s[b:]

    # 2b. dense attribute storage
    s = _sub(
        s,
        """        let [name, value] = this.unpack_attribute(offset);
        attrs[name] = value;
      }
      return attrs;
    }""",
        """        let [name, value] = this.unpack_attribute(offset);
        attrs[name] = value;
      }
      // MARVIN patch: dense attributes (Attribute Info message, type 21)
      for (let msg of this.find_msg_type(21)) {
        let offset = msg.get("offset_to_message");
        let [version, flags] = struct.unpack_from("<BB", this.fh, offset);
        offset += 2;
        if (flags & 1) offset += 2;
        let [heap_address, name_btree_address] = struct.unpack_from("<QQ", this.fh, offset);
        if (heap_address == UNDEFINED_ADDRESS || name_btree_address == UNDEFINED_ADDRESS) continue;
        let heap, btree;
        try {
          heap = new FractalHeap(this.fh, heap_address);
          btree = new BTreeV2AttrNames(this.fh, name_btree_address);
        } catch (e) {
          console.warn("jsfive: dense attribute storage not readable: " + e);
          continue;
        }
        for (let record of btree.iter_records()) {
          if (record.get("flags") & 2) {
            console.warn("jsfive: shared attribute message skipped");
            continue;
          }
          try {
            let data = heap.get_data(record.get("heapid"));
            let [name, value] = this.unpack_attribute(0, data);
            attrs[name] = value;
          } catch (e) {
            console.warn("jsfive: dense attribute not read: " + e);
          }
        }
      }
      return attrs;
    }""",
        "dense attributes",
    )
    s = _sub(
        s,
        """  // esm/misc-low-level.js
""",
        """  var BTreeV2AttrNames = class extends BTreeV2 {
    constructor() {
      super(...arguments);
      // MARVIN patch: version-2 B-tree of attribute names (type 8)
      __publicField(this, "NODE_TYPE", 8);
    }
    _parse_record(buf, offset, size) {
      return /* @__PURE__ */ new Map([["heapid", buf.slice(offset, offset + 8)], ["flags", struct.unpack_from("<B", buf, offset + 8)[0]]]);
    }
  };

  // esm/misc-low-level.js
""",
        "attribute B-tree",
    )

    # 3. chunked numeric data: copy chunk rows into a typed array
    s = _sub(
        s,
        """      var data = new Array(data_size);
      let chunk_buffer_size = chunk_size * item_size;
      for (var node2 of this.all_nodes.get(0)) {""",
        """      let chunk_buffer_size = chunk_size * item_size;
      var DPCtor = true_dtype == null ? DP_TYPED[item_getter] : null;
      if (DPCtor) {
        let out = new DPCtor(data_size);
        let last = dims - 1;
        let cl = chunk_shape[last];
        let rows = chunk_size / cl;
        let ci = new Array(last).fill(0);
        for (let node2 of this.all_nodes.get(0)) {
          let keys = node2.get("keys"), addrs = node2.get("addresses");
          for (let ik = 0; ik < keys.length; ik++) {
            let key = keys[ik], addr = addrs[ik], buf;
            if (filter_pipeline == null) buf = this.fh.slice(addr, addr + chunk_buffer_size);
            else buf = this._filter_chunk(this.fh.slice(addr, addr + key.get("chunk_size")), key.get("filter_mask"), filter_pipeline, item_size);
            let have = Math.min(chunk_size, Math.floor(buf.byteLength / item_size));
            let src = DP_LITTLE_HOST && !item_big_endian ? new DPCtor(buf, 0, have) : null;
            let view = src ? null : new DataView64(buf);
            let off = key.get("chunk_offset");
            let n = Math.min(cl, data_shape[last] - off[last]);
            ci.fill(0);
            for (let r = 0; r < rows; r++) {
              let dst = off[last], inb = n > 0;
              for (let d = 0; d < last && inb; d++) {
                let p = off[d] + ci[d];
                if (p >= data_shape[d]) inb = false;
                else dst += p * data_strides[d];
              }
              let s0 = r * cl;
              if (inb && s0 + n <= have) {
                if (src) out.set(src.subarray(s0, s0 + n), dst);
                else for (let k = 0; k < n; k++) out[dst + k] = view[item_getter]((s0 + k) * item_size, !item_big_endian, item_size);
              }
              for (let d = last - 1; d >= 0; d--) {
                if (++ci[d] < chunk_shape[d]) break;
                ci[d] = 0;
              }
            }
          }
        }
        return out;
      }
      var data = new Array(data_size);
      for (var node2 of this.all_nodes.get(0)) {""",
        "typed chunks",
    )

    # 4. contiguous numeric data
    s = _sub(
        s,
        """          let [item_getter, item_is_big_endian, item_size] = dtype_getter(dtype);
          let output = new Array(fullsize);""",
        """          let [item_getter, item_is_big_endian, item_size] = dtype_getter(dtype);
          let DPCtor = DP_TYPED[item_getter];
          if (DPCtor && DP_LITTLE_HOST && !item_is_big_endian) {
            return new DPCtor(this.fh.slice(data_offset, data_offset + fullsize * item_size));
          }
          let output = new Array(fullsize);""",
        "typed contiguous",
    )
    s = _sub(s, "  // esm/btree.js\n", TYPED + "\n  // esm/btree.js\n", "typed table")
    for bad in ("</script", "<!--"):
        if bad in s.lower():
            raise SystemExit(f"jsfive source contains {bad!r}: cannot inline")
    # Header comment of the patched copy (MARVIN 1.0, F3). It must name: the upstream (jsfive 0.4.2 by NIST,
    # in the public domain by its own statement), the pyfive code inside it with its copyright line and licence name
    # (BSD 3-Clause; the full text is in the About tab and THIRD_PARTY_NOTICES.md), and that this copy
    # was modified, by whom, when and how. src/check_licences.py looks for "Modified for MARVIN".
    head = (
        "/* jsfive 0.4.2, https://github.com/usnistgov/jsfive (NIST; public domain, its own statement).\n"
        "   Contains code ported from pyfive, Copyright (c) 2016 Jonathan J. Helmus, BSD 3-Clause licence\n"
        "   (full text in the About tab and THIRD_PARTY_NOTICES.md).\n"
        "   Modified for MARVIN by Walter Adame Gonzalez, November 2026, with src/jsfive_patch.py:\n"
        "   phase-change object headers, dense attribute storage as libminc writes it, typed-array reads\n"
        "   of chunked and contiguous datasets. */\n"
    )
    return head + s


if __name__ == "__main__":
    out = patched_source()
    print(f"patched jsfive: {len(out):,} chars")
