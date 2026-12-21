const fs = require('node:fs');
const {stripTypeScriptTypes} = require('node:module');
fs.mkdirSync('dist',{recursive:true});
for (const name of ['extension','server','gate']) {
  const ts = fs.readFileSync('src/'+name+'.ts','utf8');
  fs.writeFileSync('dist/'+name+'.js',stripTypeScriptTypes(ts));
}
