'use strict';
const {TextDecoder}=require('node:util');
function decodeTextFile(bytes,choice='auto'){
  const bom=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':
    bytes[0]===239&&bytes[1]===187&&bytes[2]===191?'utf-8':null;
  let encoding=choice;
  if(choice==='auto'){
    encoding=bom||'utf-8';
    if(!bom && bytes.length>=4 && bytes.length%2===0){
      let odd=0,even=0,n=Math.min(4096,bytes.length);
      for(let i=0;i<n;i+=2){if(!bytes[i])even++;if(!bytes[i+1])odd++;}
      if(odd>n/8 && even*5<odd)encoding='utf-16le';
      if(even>n/8 && odd*5<even)encoding='utf-16be';
    }
  }
  if(!['utf-8','utf-16le','utf-16be','windows-1258'].includes(encoding))throw Error('Bảng mã không hợp lệ.');
  try{
    const value=new TextDecoder(encoding,{fatal:true}).decode(bytes);
    if(value.includes('\0'))throw Error('NUL');
    return {encoding,content:value.replace(/\r\n?/g,'\n').normalize('NFC')};
  } catch {throw Error('Không đọc được chữ. Hãy thử chọn bảng mã khác rồi kiểm tra bản xem trước.');}
}
module.exports={decodeTextFile};
