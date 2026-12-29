import {attempt} from './ui'

export async function compactImage(e:Event,apply:(data:string)=>void,max=240){
 const input=e.target as HTMLInputElement,file=input.files?.[0]
 input.value=''
 if(!file)return
 await attempt(async()=>{
  if(!['image/png','image/webp','image/jpeg'].includes(file.type)||file.size>24*1024*1024)throw new Error('请选择 24 MB 以内的 PNG、JPEG 或 WebP 图片。')
  const bitmap=await createImageBitmap(file)
  try{
   const ratio=Math.min(1,max/Math.max(bitmap.width,bitmap.height))
   const canvas=document.createElement('canvas')
   canvas.width=Math.max(1,Math.round(bitmap.width*ratio))
   canvas.height=Math.max(1,Math.round(bitmap.height*ratio))
   const ctx=canvas.getContext('2d')
   if(!ctx)throw new Error('无法读取图片')
   ctx.imageSmoothingQuality='high'
   ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
   const data=canvas.toDataURL('image/webp',.89)
   if(data.length>4000000)throw new Error('图片较大，请缩小后再次选择')
   apply(data)
  }finally{bitmap.close()}
 })
}
