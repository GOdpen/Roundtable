import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  base: './',
  plugins: [vue(),{
    name:'roundtable-static-files',
    apply:'build',
    // @xyflow/vue 2.1 includes absolute CI paths in component __file labels.
    // Keep the component name without embedding the upstream build directory.
    transform(code,id){
      if(!/\/node_modules\/@xyflow\/vue\/dist\/index\.m?js$/.test(id.replaceAll('\\','/')))return
      const relative=code.replace(/\/home\/runner\/work\/xyflow\/xyflow\/packages\/vue\/src\//g,'@xyflow/vue/src/')
      return relative===code?undefined:{code:relative,map:null}
    },
    generateBundle(){
      for(const fileName of ['roundtable.svg','night-reading.png']){
        this.emitFile({type:'asset',fileName,source:readFileSync(new URL('./public/'+fileName,import.meta.url))})
      }
    },
    writeBundle(options,bundle){
      if(!options.dir)throw Error('缺少构建目录')
      const dir=options.dir+'/.vite'
      mkdirSync(dir,{recursive:true})
      writeFileSync(dir+'/roundtable-files.json',JSON.stringify(Object.keys(bundle).sort()))
    },
  }],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: { target: 'chrome140', copyPublicDir:false },
  server: { host: '127.0.0.1' },
})
