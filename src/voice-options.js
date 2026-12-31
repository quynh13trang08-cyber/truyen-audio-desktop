'use strict';
// The model also contains speaker 2 (male). Only these female profiles can be used.
const VietnameseVoices = (() => {
  const choices = Object.freeze([
    {key:'lan-bright',name:'Ngọc Lan · Nữ trẻ, tông sáng',sid:0,tone:2**(1/12),length:1},
    {key:'lan',name:'Ngọc Lan · Nữ Bắc, tự nhiên',sid:0,tone:1,length:1},
    {key:'ha',name:'Thu Hà · Nữ Bắc',sid:3,tone:1,length:1.2},
    {key:'anh',name:'Minh Anh · Nữ Bắc',sid:1,tone:1,length:1.2},
    {key:'nhi',name:'Yến Nhi · Nữ Nam',sid:4,tone:1,length:1}
  ].map(v=>Object.freeze(v)));
  return Object.freeze({choices, pick:key=>choices.find(v=>v.key===key)||choices[0]});
})();
if(typeof module!=='undefined') module.exports=VietnameseVoices;
