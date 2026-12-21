from pathlib import Path
import json,zipfile,sys,xml.etree.ElementTree as ET
out=Path(sys.argv[1] if len(sys.argv)>1 else 'release')
out.mkdir(exist_ok=True,parents=True)
p=json.loads(Path('package.json').read_text())
stem=p['name']+'-'+p['version']
vsix=out/(stem+'.vsix')
manifest=f'''<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
 <Metadata>
  <Identity Language="en-US" Id="{p['name']}" Version="{p['version']}" Publisher="{p['publisher']}"/>
  <DisplayName>{p['displayName']}</DisplayName>
  <Description xml:space="preserve">{p['description']}</Description>
  <Tags>continue,mcp</Tags><Categories>Other</Categories>
  <GalleryFlags>Public</GalleryFlags>
  <Properties>
   <Property Id="Microsoft.VisualStudio.Code.Engine" Value="{p['engines']['vscode']}"/>
   <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="ui"/>
   <Property Id="Microsoft.VisualStudio.Code.ExecutesCode" Value="true"/>
  </Properties>
  <License>extension/LICENSE.txt</License>
 </Metadata>
 <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
 <Dependencies/>
 <Assets>
  <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
  <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
  <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true"/>
 </Assets>
</PackageManifest>'''
types='''<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="json" ContentType="application/json"/>
<Default Extension="js" ContentType="application/javascript"/>
<Default Extension="png" ContentType="image/png"/>
<Default Extension="md" ContentType="text/markdown"/>
<Default Extension="txt" ContentType="text/plain"/>
<Default Extension="vsixmanifest" ContentType="text/xml"/>
</Types>'''
base=['package.json','README.md','LICENSE.txt'] + [str(f) for f in sorted(Path('docs').rglob('*')) if f.is_file() and f.suffix in ('.md','.png')]
with zipfile.ZipFile(vsix,'w',zipfile.ZIP_DEFLATED) as z:
    z.writestr('extension.vsixmanifest',manifest)
    z.writestr('[Content_Types].xml',types)
    for f in base+['dist/extension.js','dist/gate.js','dist/server.js']:z.write(f,'extension/'+f)
with zipfile.ZipFile(vsix) as z:
    assert z.testzip() is None
    ET.fromstring(z.read('[Content_Types].xml'))
    xml=ET.fromstring(z.read('extension.vsixmanifest'))
    for a in xml.findall('.//{*}Asset'):assert a.get('Path') in z.namelist()
    assert 'extension/'+p['main'].removeprefix('./') in z.namelist()
with zipfile.ZipFile(out/(stem+'-source.zip'),'w',zipfile.ZIP_DEFLATED) as z:
    for f in base+['build.cjs','package.py','src/extension.ts','src/gate.ts','src/server.ts','test/session.test.cjs','test/capture.sh','.gitignore','.github/workflows/screenshots.yml','.github/workflows/release.yml']:
        z.write(f,stem+'/'+f)
