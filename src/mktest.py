import re
d=open('dist.html',encoding='utf-8').read()
cap='''<script>
window.__log=[];
window.prompt=function(){return null;};
window.onerror=function(m,s,l,c,e){__log.push('ERR '+m+' @'+l+':'+c+(e&&e.stack?' | '+String(e.stack).split('\\n').slice(0,4).join(' / '):''));};
window.addEventListener('unhandledrejection',function(e){__log.push('REJ '+(e.reason&&e.reason.stack||e.reason));});
(function(){var ce=console.error;console.error=function(){__log.push('CE '+[].map.call(arguments,function(x){return x&&x.stack||String(x)}).join(' '));ce.apply(console,arguments)};})();
</script>
'''
d=d.replace('<head>','<head>\n'+cap,1)
d=d.replace('  </body>','    <script src="tests.js"></script>\n    <script src="tests_v4.js"></script>\n    <script src="tests_v41.js"></script>\n    <script src="tests_v42.js"></script>\n    <script src="tests_v43.js"></script>\n    <script src="tests_v44.js"></script>\n    <script src="tests_v45.js"></script>\n    <script src="tests_v46.js"></script>\n    <script src="tests_v50.js"></script>\n    <script src="tests_v50ui.js"></script>\n    <script src="tests_v50b.js"></script>\n    <script src="tests_v50c.js"></script>\n    <script src="tests_v50mesh.js"></script>\n    <script src="tests_v50d.js"></script>\n    <script src="tests_v50dkeys.js"></script>\n    <script src="tests_v50dui.js"></script>\n    <script src="tests_marvin.js"></script>\n    <script src="tests_v11.js"></script>\n    <script src="tests_v12.js"></script>\n    <script src="tests_v13.js"></script>\n    <script src="tests_v14.js"></script>\n    <script src="tests_v15.js"></script>\n    <script src="tests_v16.js"></script>\n    <script src="tests_v17.js"></script>\n  </body>',1)
open('test.html','w',encoding='utf-8').write(d)
# test_ipad.html: as Safari on an iPad: no folder or file pickers, a share sheet (stubbed: it records the files)
ipad = '''<script>
for (const k of ["showDirectoryPicker", "showOpenFilePicker", "showSaveFilePicker"]) { try { Object.defineProperty(window, k, { value: undefined, configurable: true }); } catch (e) {} }
window.__shared = [];
Object.defineProperty(Navigator.prototype, "canShare", { value: () => true, configurable: true });
Object.defineProperty(Navigator.prototype, "share", { value: async (d) => { window.__shared.push(...(d.files || []).map((f) => ({ name: f.name, size: f.size }))); }, configurable: true });
</script>
'''
open('test_ipad.html','w',encoding='utf-8').write(d.replace('<head>', '<head>\n' + ipad, 1))
print('test.html and test_ipad.html written')
