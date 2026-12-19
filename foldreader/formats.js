/*!
 * Fold Reader — book format engine
 * Copyright (c) 2026 Leigh McEnderry. All rights reserved.
 *
 * Turns EPUB, MOBI/AZW/AZW3, FB2, DOCX, RTF, HTML, Markdown, plain text and CBZ comics
 * into "sections" of paragraphs. Paragraph conventions inside a section (paragraphs are separated by a blank line):
 *   "" + key   an image (resolved later through imgs(key))
 *   "" + text  a heading
 */
var Formats=(function(){
'use strict';
var IMG='', HEAD='', SEC_MAX=16000;

/* ---------- small helpers ---------- */
function dec(buf,enc){ try{ return new TextDecoder(enc||'utf-8').decode(buf); }catch(e){ return new TextDecoder('utf-8').decode(buf); } }
function sniffText(buf){ var b=new Uint8Array(buf);
  if(b[0]===0xEF&&b[1]===0xBB&&b[2]===0xBF) return dec(b.subarray(3),'utf-8');
  if(b[0]===0xFF&&b[1]===0xFE) return dec(b,'utf-16le');
  if(b[0]===0xFE&&b[1]===0xFF) return dec(b,'utf-16be');
  try{ return new TextDecoder('utf-8',{fatal:true}).decode(b); }catch(e){}
  var hi=0, top=0, n=Math.min(b.length,300000); for(var i=0;i<n;i++){ if(b[i]>=0x80){ hi++; if(b[i]>=0xC0) top++; } }
  return dec(b,(hi>50&&top/hi>0.7)?'windows-1251':'windows-1252'); }
function xmlEnc(buf){ var head=dec(new Uint8Array(buf).subarray(0,300),'latin1'), m=/encoding=["']([\w-]+)["']/i.exec(head); return m?m[1]:'utf-8'; }
function tags(d,name){ var out=[], all=d.getElementsByTagName('*'); for(var i=0;i<all.length;i++){ var e=all[i]; if(e.localName===name||(e.localName||'').split(':').pop()===name) out.push(e); } return out; }
function first(d,name){ return tags(d,name)[0]||null; }
function txt(e){ return e?(e.textContent||'').replace(/\s+/g,' ').trim():''; }
function resolvePath(dir,href){ href=(href||'').split('#')[0]; try{ href=decodeURIComponent(href); }catch(e){}
  var st=[]; (dir+href).split('/').forEach(function(s){ if(s==='..') st.pop(); else if(s&&s!=='.') st.push(s); }); return st.join('/'); }
function dirOf(p){ return p.indexOf('/')>=0?p.replace(/[^/]+$/,''):''; }
function parseXml(s){ var P=new DOMParser(), d=P.parseFromString(s,'application/xml'); if(d.getElementsByTagName('parsererror').length) d=P.parseFromString(s,'text/html'); return d; }
function natCmp(a,b){ return a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'}); }
function imgType(u8){ if(u8[0]===0xFF&&u8[1]===0xD8) return 'image/jpeg'; if(u8[0]===0x89&&u8[1]===0x50) return 'image/png';
  if(u8[0]===0x47&&u8[1]===0x49) return 'image/gif'; if(u8[0]===0x42&&u8[1]===0x4D) return 'image/bmp'; if(u8[0]===0x52&&u8[1]===0x49&&u8[8]===0x57) return 'image/webp'; return ''; }
function shrink(src,w){ w=w||240; return new Promise(function(res){ var im=new Image(); im.onload=function(){ try{ var h=Math.round(im.height/im.width*w)||360, c=document.createElement('canvas'); c.width=w; c.height=h;
    c.getContext('2d').drawImage(im,0,0,w,h); res(c.toDataURL('image/jpeg',.75)); }catch(e){ res(''); } }; im.onerror=function(){ res(''); }; im.src=src; }); }
function blobCover(blob){ if(!blob) return Promise.resolve(''); var u=URL.createObjectURL(blob); return shrink(u).then(function(r){ URL.revokeObjectURL(u); return r; }); }

/* ---------- HTML to paragraphs ---------- */
var BLOCK=/^(p|div|h[1-6]|li|blockquote|section|article|tr|pre|dt|dd|figcaption|figure|header|footer|aside|table|ul|ol|hr|br|body|center|mbp:pagebreak|address)$/;
var SKIP=/^(script|style|head|math|nav|title|noscript|template|rt|rp)$/;
function htmlDoc(src){ var P=new DOMParser(), d=null;
  if(/^\s*<\?xml|xmlns=/.test(src.slice(0,600))){ d=P.parseFromString(src,'application/xhtml+xml'); if(d.getElementsByTagName('parsererror').length||!tags(d,'body').length) d=null; }
  return d||P.parseFromString(src,'text/html'); }
/* opts.img(el) returns an image key or null; returns {paras, ids:{id:paraIndex}, title} */
function htmlParas(src,opts){ opts=opts||{}; var d=typeof src==='string'?htmlDoc(src):src;
  var root=first(d,'body')||d.documentElement, out=[], ids={}, buf='', head=false;
  function flush(){ var t=buf.replace(/\s+/g,' ').trim(); if(t) out.push(head?HEAD+t:t); buf=''; }
  (function walk(n,inHead){ for(var c=n.firstChild;c;c=c.nextSibling){
    if(c.nodeType===3){ buf+=c.nodeValue; continue; } if(c.nodeType!==1) continue;
    var nm=(c.localName||'').toLowerCase(); if(SKIP.test(nm)) continue;
    var id=c.getAttribute&&(c.getAttribute('id')||(nm==='a'&&c.getAttribute('name'))); if(id&&!(id in ids)) ids[id]=out.length+(buf.trim()?1:0);
    if(nm==='img'||nm==='image'){ var k=opts.img?opts.img(c):null; if(k){ flush(); out.push(IMG+k); } else { var alt=c.getAttribute('alt'); if(alt&&alt.length>1&&alt.length<200&&!/^(image|img|cover|picture)$/i.test(alt)) buf+=' '; } continue; }
    if(nm==='svg'){ var im=first(c,'image'); if(im&&opts.img){ var k2=opts.img(im); if(k2){ flush(); out.push(IMG+k2); } } continue; }
    if(nm==='sup'&&/^\s*\[?\d{1,3}\]?\s*$/.test(c.textContent||'')&&opts.dropNoteRefs) continue;
    var blk=BLOCK.test(nm), h=/^h[1-6]$/.test(nm);
    if(blk){ flush(); } var was=head; if(h){ head=true; }
    walk(c);
    if(blk||h){ flush(); } head=was; } })(root);
  flush(); var t=first(d,'title'); return {paras:out,ids:ids,title:txt(t)}; }

/* ---------- sections ---------- */
function splitBig(p){ if(p.length<=4000) return [p]; var parts=p.match(/[^.!?…]+[.!?…]+["')\]”’]*\s*|[^.!?…]+$/g)||[p], out=[], buf='';
  parts.forEach(function(s){ if(buf.length+s.length>3000&&buf){ out.push(buf.trim()); buf=''; } while(s.length>4000){ out.push(s.slice(0,3000)); s=s.slice(3000); } buf+=s; });
  if(buf.trim()) out.push(buf.trim()); return out; }
/* units: [{paras, ids}] — each unit starts a new section; returns sections and fills unit.loc[paraIndex]={page,para} */
function build(units){ var sections=[], cur=[], len=0;
  function flush(){ if(cur.length){ sections.push(cur.join('\n\n')); cur=[]; len=0; } }
  units.forEach(function(u){ flush(); u.loc=[];
    u.paras.forEach(function(p,pi){ var pieces=p.charAt(0)===IMG||p.charAt(0)===HEAD?[p]:splitBig(p);
      pieces.forEach(function(x,xi){ if(len+x.length>SEC_MAX&&cur.length) flush(); if(xi===0) u.loc[pi]={page:sections.length+1,para:cur.length}; cur.push(x); len+=x.length+2; }); }); });
  flush(); if(!sections.length) sections.push(''); return sections; }
function locate(u,pi){ if(!u||!u.loc) return null; for(var i=pi||0;i<u.loc.length;i++) if(u.loc[i]) return u.loc[i]; return null; }
/* split one paragraph list into units at headings, and list the headings as chapters */
function byHeads(paras){ var units=[], cur={paras:[]}, chapters=[];
  paras.forEach(function(p){ if(p.charAt(0)===HEAD&&cur.paras.length){ units.push(cur); cur={paras:[]}; }
    if(p.charAt(0)===HEAD&&cur.paras.length===0) cur.title=p.slice(1);
    cur.paras.push(p); });
  if(cur.paras.length) units.push(cur);
  var sections=build(units);
  units.forEach(function(u){ if(u.title){ var l=locate(u,0); if(l) chapters.push({title:clip(u.title),level:0,page:l.page,para:l.para}); } });
  return {sections:sections,chapters:chapters}; }
function clip(t){ t=(t||'').replace(/\s+/g,' ').trim(); return t.length>80?t.slice(0,78)+'…':t; }

/* ---------- image loader with object-url cache ---------- */
function imgLoader(fetchBlob){ var cache={}; var fn=function(key){ if(!cache[key]) cache[key]=Promise.resolve().then(function(){ return fetchBlob(key); })
    .then(function(b){ return b?URL.createObjectURL(b):''; }).catch(function(){ return ''; }); return cache[key]; };
  fn.free=function(){ Object.keys(cache).forEach(function(k){ cache[k].then(function(u){ if(u) URL.revokeObjectURL(u); }); }); cache={}; }; return fn; }
function zipBlob(zip,path){ var f=zip.file(path); if(!f) return Promise.resolve(null);
  return f.async('uint8array').then(function(u8){ var t=imgType(u8)||(/\.svg$/i.test(path)?'image/svg+xml':'application/octet-stream'); return new Blob([u8],{type:t}); }); }

/* ---------- EPUB ---------- */
function loadEpub(blob){ if(!window.JSZip) return Promise.reject(new Error('nozip'));
  return JSZip.loadAsync(blob).then(function(zip){
    var c=zip.file('META-INF/container.xml'); if(!c) throw new Error('bad');
    return c.async('string').then(function(s){ var rf=first(parseXml(s),'rootfile'); if(!rf) throw new Error('bad');
      var opf=rf.getAttribute('full-path'), dir=dirOf(opf), of=zip.file(opf); if(!of) throw new Error('bad');
      if(zip.file('META-INF/encryption.xml')) { /* fonts are often obfuscated harmlessly; real DRM shows as unreadable text below */ }
      return of.async('string').then(function(o){ var d=parseXml(o), man={}, byPath={}, cov=null, cid=null, navItem=null;
        tags(d,'item').forEach(function(it){ var m={id:it.getAttribute('id'),href:it.getAttribute('href')||'',type:it.getAttribute('media-type')||'',props:it.getAttribute('properties')||''};
          m.path=resolvePath(dir,m.href); man[m.id]=m; byPath[m.path]=m; if(/cover-image/.test(m.props)) cov=m; if(/(^|\s)nav(\s|$)/.test(m.props)) navItem=m; });
        tags(d,'meta').forEach(function(m){ if(m.getAttribute('name')==='cover') cid=m.getAttribute('content'); });
        if(!cov&&cid&&man[cid]) cov=man[cid];
        if(!cov) Object.keys(man).forEach(function(id){ if(!cov&&/^image\//.test(man[id].type)&&/cover/i.test(id+man[id].href)) cov=man[id]; });
        var title=txt(first(d,'title')), author=tags(d,'creator').map(txt).filter(Boolean).join(', '), lang=txt(first(d,'language'));
        var spine=first(d,'spine'), ncxItem=spine&&spine.getAttribute('toc')?man[spine.getAttribute('toc')]:null;
        if(!ncxItem) Object.keys(man).forEach(function(id){ if(!ncxItem&&/ncx/.test(man[id].type)) ncxItem=man[id]; });
        var files=tags(d,'itemref').filter(function(r){ return r.getAttribute('linear')!=='no'||true; }).map(function(r){ return man[r.getAttribute('idref')]; })
          .filter(function(m){ return m&&/html|xml/.test(m.type)&&!/ncx/.test(m.type); });
        var units=[], unitByPath={}, chain=Promise.resolve();
        files.forEach(function(m){ chain=chain.then(function(){ var f=zip.file(m.path); if(!f) return;
          return f.async('string').then(function(h){ var fdir=dirOf(m.path);
            var r=htmlParas(h,{img:function(el){ var src=el.getAttribute('src')||el.getAttribute('xlink:href')||el.getAttribute('href')||(el.getAttributeNS&&el.getAttributeNS('http://www.w3.org/1999/xlink','href'));
              if(!src||/^data:/.test(src)) return null; var p=resolvePath(fdir,src); return zip.file(p)?'z:'+p:null; }});
            var u={paras:r.paras,ids:r.ids,path:m.path}; units.push(u); unitByPath[m.path]=u; }); }); });
        var toc=[];
        chain=chain.then(function(){ var tf=navItem&&zip.file(navItem.path);
          if(tf) return tf.async('string').then(function(ns){ var nd=parseXml(ns), navs=tags(nd,'nav'), nav=navs.find(function(n){ return /toc/.test(n.getAttribute('epub:type')||n.getAttribute('type')||n.getAttribute('role')||''); })||navs[0];
            if(!nav) return; var ndir=dirOf(navItem.path);
            (function walk(ol,lv){ [].forEach.call(ol.children,function(li){ if((li.localName||'')!=='li') return; var a=null, sub=null;
              [].forEach.call(li.children,function(ch){ var n=ch.localName; if(!a&&(n==='a'||n==='span')) a=ch; if(n==='ol'||n==='ul') sub=ch; });
              if(a){ var href=a.getAttribute('href')||''; toc.push({title:txt(a),level:lv,path:href?resolvePath(ndir,href):'',frag:href.split('#')[1]||''}); }
              if(sub) walk(sub,lv+1); }); })(first(nav,'ol')||nav,0); });
        }).then(function(){ if(toc.length||!ncxItem) return; var nf=zip.file(ncxItem.path); if(!nf) return;
          return nf.async('string').then(function(ns){ var nd=parseXml(ns), ndir=dirOf(ncxItem.path), map=first(nd,'navMap'); if(!map) return;
            (function walk(n,lv){ [].forEach.call(n.children,function(np){ if(np.localName!=='navPoint') return; var lab=first(np,'text'), ct=null;
              [].forEach.call(np.children,function(ch){ if(ch.localName==='content') ct=ch; });
              var src=ct?ct.getAttribute('src')||'':''; toc.push({title:txt(lab),level:lv,path:src?resolvePath(ndir,src):'',frag:src.split('#')[1]||''}); walk(np,lv+1); }); })(map,0); }); });
        var cover='';
        if(cov&&/^image\//.test(cov.type)) chain=chain.then(function(){ return zipBlob(zip,cov.path).then(blobCover).then(function(u){ cover=u; }).catch(function(){}); });
        return chain.then(function(){ var sections=build(units), chapters=[];
          toc.forEach(function(t){ var u=unitByPath[t.path]; if(!u) return; var pi=t.frag&&(t.frag in u.ids)?u.ids[t.frag]:0, l=locate(u,pi)||locate(u,0); if(!l) return;
            chapters.push({title:clip(t.title)||'Untitled',level:Math.min(t.level,3),page:l.page,para:l.para}); });
          if(!chapters.length) units.forEach(function(u){ var l=locate(u,0); if(!l) return; var p=u.paras.find(function(x){ return x.charAt(0)!==IMG; })||'';
            if(p) chapters.push({title:clip(p.replace(HEAD,'')),level:0,page:l.page,para:l.para}); });
          var total=sections.join('').replace(/[^\n]*/g,'').trim().length;
          if(total<20&&!units.some(function(u){ return u.paras.some(function(p){ return p.charAt(0)===IMG; }); })) throw new Error(zip.file('META-INF/encryption.xml')?'drm':'empty');
          return {title:title,author:author,lang:lang,sections:sections,chapters:chapters,cover:cover,imgs:imgLoader(function(k){ return zipBlob(zip,k.slice(2)); })}; }); }); }); }); }

/* ---------- CBZ comics (and zips holding a single book) ---------- */
function loadZip(blob,name){ return JSZip.loadAsync(blob).then(function(zip){ var all=Object.keys(zip.files).filter(function(p){ return !zip.files[p].dir&&!/(^|\/)(__MACOSX|\.)/.test(p); });
  var pics=all.filter(function(p){ return /\.(jpe?g|png|gif|webp|bmp)$/i.test(p); }).sort(natCmp);
  var inner=all.find(function(p){ return /\.(fb2|epub|txt|html?|md)$/i.test(p); });
  if(pics.length<2&&inner){ return zip.file(inner).async('blob').then(function(b){ return load(b,kindOf(inner,''),inner); }); }
  if(!pics.length) throw new Error('empty');
  var units=pics.map(function(p){ return {paras:[IMG+'z:'+p]}; }), sections=build(units);
  // one picture per section so each picture is a page
  sections=pics.map(function(p){ return IMG+'z:'+p; });
  return zipBlob(zip,pics[0]).then(blobCover).catch(function(){ return ''; }).then(function(cover){
    return {title:'',author:'',sections:sections,chapters:[],cover:cover,comic:true,imgs:imgLoader(function(k){ return zipBlob(zip,k.slice(2)); })}; }); }); }

/* ---------- FB2 ---------- */
function loadFb2(blob){ return blob.arrayBuffer().then(function(buf){ var s=dec(buf,xmlEnc(buf)), d=new DOMParser().parseFromString(s,'application/xml');
  if(d.getElementsByTagName('parsererror').length) d=new DOMParser().parseFromString(s,'text/html');
  var bins={}; tags(d,'binary').forEach(function(b){ bins[b.getAttribute('id')]={type:b.getAttribute('content-type')||'image/jpeg',data:(b.textContent||'').replace(/\s+/g,'')}; });
  function href(el){ var h=el.getAttribute('l:href')||el.getAttribute('xlink:href')||el.getAttribute('href')||(el.getAttributeNS&&el.getAttributeNS('http://www.w3.org/1999/xlink','href'))||'';
    if(!h){ for(var i=0;i<el.attributes.length;i++) if(/href$/i.test(el.attributes[i].name)) h=el.attributes[i].value; } return h.replace(/^#/,''); }
  var ti=first(d,'title-info'), title=txt(ti&&first(ti,'book-title')), lang=txt(ti&&first(ti,'lang'));
  var author=ti?tags(ti,'author').map(function(a){ return [txt(first(a,'first-name')),txt(first(a,'middle-name')),txt(first(a,'last-name'))].filter(Boolean).join(' ')||txt(first(a,'nickname')); }).filter(Boolean).join(', '):'';
  var units=[], chapters=[], cu={paras:[],heads:[]};
  function newUnit(){ if(cu.paras.length) units.push(cu); cu={paras:[],heads:[]}; }
  function walk(el,depth){ [].forEach.call(el.children,function(c){ var n=c.localName;
    if(n==='section'){ var t=null; [].forEach.call(c.children,function(x){ if(x.localName==='title') t=x; });
      if(t){ newUnit(); var tt=[].map.call(tags(t,'p'),txt).filter(Boolean).join('. ')||txt(t); cu.heads.push({title:tt,level:Math.min(depth,3),para:cu.paras.length}); }
      walk(c,depth+1); return; }
    if(n==='title'){ var tt2=[].map.call(tags(c,'p'),txt).filter(Boolean).join('. ')||txt(c); if(tt2) cu.paras.push(HEAD+tt2); return; }
    if(n==='p'||n==='v'||n==='text-author'||n==='td'||n==='th'){ var t3=txt(c); if(t3) cu.paras.push(t3); return; }
    if(n==='subtitle'){ var t4=txt(c); if(t4) cu.paras.push(HEAD+t4); return; }
    if(n==='image'){ var id=href(c); if(bins[id]) cu.paras.push(IMG+'b:'+id); return; }
    if(n==='empty-line') return; walk(c,depth); }); }
  tags(d,'body').forEach(function(b,i){ if(i>0) newUnit(); walk(b,0); }); newUnit();
  var sections=build(units);
  units.forEach(function(u){ u.heads.forEach(function(h){ var l=locate(u,h.para); if(l) chapters.push({title:clip(h.title),level:h.level,page:l.page,para:l.para}); }); });
  var cp=ti&&first(ti,'coverpage'), ci=cp&&first(cp,'image'), cid=ci?href(ci):'';
  function b64blob(id){ var b=bins[id]; if(!b) return null; var bin=atob(b.data), u8=new Uint8Array(bin.length); for(var i=0;i<bin.length;i++) u8[i]=bin.charCodeAt(i); return new Blob([u8],{type:imgType(u8)||b.type}); }
  return blobCover(cid?b64blob(cid):null).catch(function(){ return ''; }).then(function(cover){
    return {title:title,author:author,lang:lang,sections:sections,chapters:chapters,cover:cover,imgs:imgLoader(function(k){ return b64blob(k.slice(2)); })}; }); }); }

/* ---------- MOBI / AZW / AZW3 / PRC ---------- */
function palmdoc(src){ var out=new Uint8Array(Math.max(4096,src.length*8)), o=0, i=0;
  function grow(n){ if(o+n>out.length){ var b=new Uint8Array((out.length+n)*2); b.set(out); out=b; } }
  while(i<src.length){ var c=src[i++]; grow(10);
    if(c>=1&&c<=8){ grow(c); for(var j=0;j<c&&i<src.length;j++) out[o++]=src[i++]; }
    else if(c<0x80){ out[o++]=c; }
    else if(c>=0xC0){ out[o++]=0x20; out[o++]=c^0x80; }
    else { var n=(c<<8)|src[i++], dist=(n>>3)&0x7FF, len=(n&7)+3; grow(len); for(var k=0;k<len;k++){ out[o]=out[o-dist]; o++; } } }
  return out.subarray(0,o); }
function trailing(data,flags){ var num=0, size=data.length, f=flags>>1;
  function entry(psize){ var bitpos=0, result=0; while(true){ var v=data[psize-1]; result|=(v&0x7F)<<bitpos; bitpos+=7; psize--; if((v&0x80)||bitpos>=28||psize===0) return result; } }
  while(f){ if(f&1) num+=entry(size-num); f>>=1; }
  if(flags&1) num+=(data[size-num-1]&3)+1; return num; }
function loadMobi(blob){ return blob.arrayBuffer().then(function(buf){ var u8=new Uint8Array(buf), dv=new DataView(buf);
  var n=dv.getUint16(76), offs=[]; for(var i=0;i<n;i++) offs.push(dv.getUint32(78+i*8));
  function rec(i){ return u8.subarray(offs[i],i+1<n?offs[i+1]:u8.length); }
  function head(ri){ var o=offs[ri], h={start:ri}; h.comp=dv.getUint16(o); h.textLen=dv.getUint32(o+4); h.textRecs=dv.getUint16(o+8); h.crypt=dv.getUint16(o+12);
    if(dec(u8.subarray(o+16,o+20),'latin1')!=='MOBI') { h.mobiLen=0; h.enc=1252; h.firstImg=-1; h.extra=0; h.exth={}; h.version=1; return h; }
    h.mobiLen=dv.getUint32(o+20); h.enc=dv.getUint32(o+28); h.version=dv.getUint32(o+36); h.firstImg=dv.getUint32(o+108);
    h.extra=h.mobiLen>=0xE4?dv.getUint16(o+0xF2):0; h.fdst=h.mobiLen>=0xE4?dv.getUint32(o+0xC0):0xFFFFFFFF;
    var nameOff=dv.getUint32(o+84), nameLen=dv.getUint32(o+88); h.name=dec(u8.subarray(o+nameOff,o+nameOff+nameLen),h.enc===65001?'utf-8':'windows-1252');
    h.exth={}; if(dv.getUint32(o+128)&0x40){ var e=o+16+h.mobiLen; if(dec(u8.subarray(e,e+4),'latin1')==='EXTH'){ var cnt=dv.getUint32(e+8), p=e+12;
      for(var k=0;k<cnt&&p<u8.length;k++){ var t=dv.getUint32(p), l=dv.getUint32(p+4); (h.exth[t]=h.exth[t]||[]).push(u8.subarray(p+8,p+l)); p+=l; } } }
    return h; }
  var h=head(0); if(h.crypt) throw new Error('drm');
  var kf8=h.exth[121]?new DataView(h.exth[121][0].buffer,h.exth[121][0].byteOffset).getUint32(0):0, main=h, isKf8=h.version>=8;
  if(kf8&&kf8<n&&kf8!==0xFFFFFFFF&&h.version<8){ /* combo file: the older MOBI part is simpler and fully supported */ }
  else if(kf8&&kf8<n&&kf8!==0xFFFFFFFF){ main=head(kf8); isKf8=true; }
  if(main.comp===17480) throw new Error('huff');
  var enc=main.enc===65001?'utf-8':'windows-1252', parts=[], total=0;
  for(var r=1;r<=main.textRecs;r++){ var d=rec(main.start+r); d=d.subarray(0,d.length-trailing(d,main.extra));
    var x=main.comp===2?palmdoc(d):d; parts.push(x); total+=x.length; }
  var all=new Uint8Array(total), q=0; parts.forEach(function(p){ all.set(p,q); q+=p.length; }); all=all.subarray(0,Math.min(total,main.textLen||total));
  if(isKf8&&main.fdst!==0xFFFFFFFF&&main.fdst<n){ var fr=rec(main.start+main.fdst<n?main.start+main.fdst:main.fdst);
    if(dec(fr.subarray(0,4),'latin1')!=='FDST') fr=rec(main.fdst);
    if(dec(fr.subarray(0,4),'latin1')==='FDST'){ var fd=new DataView(fr.buffer,fr.byteOffset), end=fd.getUint32(16); if(end>0&&end<=all.length) all=all.subarray(0,end); } }
  var html=dec(all,enc);
  function s1(t){ var b=h.exth[t]||main.exth[t]; return b?dec(b[0],enc):''; }
  var title=s1(503)||main.name||h.name||'', author=(h.exth[100]||main.exth[100]||[]).map(function(b){ return dec(b,enc); }).join(', ');
  var lang=s1(524);
  var firstImg=main.firstImg===0xFFFFFFFF?-1:main.firstImg+(main===h?0:main.start);
  function recBlob(idx){ if(idx<0||idx>=n) return null; var d=rec(idx), t=imgType(d); return t?new Blob([d],{type:t}):null; }
  var B32='0123456789ABCDEFGHIJKLMNOPQRSTUV';
  var r=htmlParas(html.replace(/<mbp:pagebreak\s*\/?>/gi,'<hr>'),{img:function(el){ var ri=el.getAttribute('recindex'), src=el.getAttribute('src')||'';
    if(ri) return 'm:'+(firstImg+parseInt(ri,10)-1);
    var m=/kindle:embed:([0-9A-V]+)/i.exec(src); if(m){ var v=0; m[1].toUpperCase().split('').forEach(function(ch){ v=v*32+B32.indexOf(ch); }); return 'm:'+(firstImg+v-1); }
    return null; }});
  var out=byHeads(r.paras);
  var covOff=h.exth[201]||main.exth[201], cov=null; if(covOff&&firstImg>=0){ var co=new DataView(covOff[0].buffer,covOff[0].byteOffset).getUint32(0); cov=recBlob(firstImg+co); }
  return blobCover(cov).catch(function(){ return ''; }).then(function(cover){
    return {title:title,author:author,lang:lang,sections:out.sections,chapters:out.chapters,cover:cover,imgs:imgLoader(function(k){ return recBlob(parseInt(k.slice(2),10)); })}; }); }); }

/* ---------- DOCX ---------- */
function loadDocx(blob){ return JSZip.loadAsync(blob).then(function(zip){ var df=zip.file('word/document.xml'); if(!df) throw new Error('bad');
  var rels={}, title='', author='';
  return Promise.all([df.async('string'), zip.file('word/_rels/document.xml.rels')?zip.file('word/_rels/document.xml.rels').async('string'):'', zip.file('docProps/core.xml')?zip.file('docProps/core.xml').async('string'):''])
  .then(function(a){ if(a[1]) tags(parseXml(a[1]),'Relationship').forEach(function(r){ rels[r.getAttribute('Id')]=resolvePath('word/',r.getAttribute('Target')||''); });
    if(a[2]){ var cd=parseXml(a[2]); title=txt(first(cd,'title')); author=txt(first(cd,'creator')); }
    var d=parseXml(a[0]), paras=[];
    tags(d,'p').forEach(function(p){ var st=first(p,'pStyle'), sv=st?(st.getAttribute('w:val')||''):'', t='';
      (function walk(n){ [].forEach.call(n.childNodes,function(c){ if(c.nodeType!==1) return; var ln=c.localName;
        if(ln==='t') t+=c.textContent; else if(ln==='tab'||ln==='br'||ln==='cr') t+=' ';
        else if(ln==='blip'){ var id=c.getAttribute('r:embed'); if(id&&rels[id]){ if(t.trim()){ paras.push(t.trim()); t=''; } paras.push(IMG+'z:'+rels[id]); } }
        else if(ln!=='p') walk(c); }); })(p);
      t=t.replace(/\s+/g,' ').trim(); if(!t) return; paras.push((/^(heading|title|berschrift|titre|titulo)/i.test(sv)?HEAD:'')+t); });
    var out=byHeads(paras);
    return {title:title,author:author,sections:out.sections,chapters:out.chapters,cover:'',imgs:imgLoader(function(k){ return zipBlob(zip,k.slice(2)); })}; }); }); }

/* ---------- RTF ---------- */
var RTF_DEST={aftncn:1,aftnsep:1,aftnsepc:1,annotation:1,atnauthor:1,atndate:1,atnicn:1,atnid:1,atnparent:1,atnref:1,atntime:1,atrfend:1,atrfstart:1,author:1,background:1,bkmkend:1,bkmkstart:1,blipuid:1,buptim:1,category:1,colorschememapping:1,colortbl:1,comment:1,company:1,creatim:1,datafield:1,datastore:1,defchp:1,defpap:1,'do':1,doccomm:1,docvar:1,dptxbxtext:1,ebcend:1,ebcstart:1,factoidname:1,falt:1,fchars:1,ffdeftext:1,ffentrymcr:1,ffexitmcr:1,ffformat:1,ffhelptext:1,ffl:1,ffname:1,ffstattext:1,field:0,file:1,filetbl:1,fldinst:1,fldtype:1,fname:1,fontemb:1,fontfile:1,fonttbl:1,footer:1,footerf:1,footerl:1,footerr:1,footnote:1,formfield:1,ftncn:1,ftnsep:1,ftnsepc:1,g:1,generator:1,gridtbl:1,header:1,headerf:1,headerl:1,headerr:1,hl:1,hlfr:1,hlinkbase:1,hlloc:1,hlsrc:1,hsv:1,htmltag:1,info:1,keycode:1,keywords:1,latentstyles:1,lchars:1,levelnumbers:1,leveltext:1,lfolevel:1,linkval:1,list:1,listlevel:1,listname:1,listoverride:1,listoverridetable:1,listpicture:1,liststylename:1,listtable:1,listtext:1,lsdlockedexcept:1,macc:1,maccPr:1,mailmerge:1,maln:1,malnScr:1,manager:1,margPr:1,mbar:1,mbarPr:1,mbaseJc:1,mbegChr:1,mborderBox:1,mborderBoxPr:1,mbox:1,mboxPr:1,mchr:1,mcount:1,mctrlPr:1,md:1,mdeg:1,mdegHide:1,mden:1,mdiff:1,mdPr:1,me:1,mendChr:1,meqArr:1,meqArrPr:1,mf:1,mfName:1,mfPr:1,mfunc:1,mfuncPr:1,mgroupChr:1,mgroupChrPr:1,mgrow:1,mhideBot:1,mhideLeft:1,mhideRight:1,mhideTop:1,mhtmltag:1,mlim:1,mlimloc:1,mlimlow:1,mlimlowPr:1,mlimupp:1,mlimuppPr:1,mm:1,mmaddfieldname:1,mmath:1,mmathPict:1,mmathPr:1,mmaxdist:1,mmc:1,mmcJc:1,mmconnectstr:1,mmconnectstrdata:1,mmcPr:1,mmcs:1,mmdatasource:1,mmheadersource:1,mmmailsubject:1,mmodso:1,mmodsofilter:1,mmodsofldmpdata:1,mmodsomappedname:1,mmodsoname:1,mmodsorecipdata:1,mmodsosort:1,mmodsosrc:1,mmodsotable:1,mmodsoudl:1,mmodsoudldata:1,mmodsouniquetag:1,mmPr:1,mmquery:1,mmr:1,mnary:1,mnaryPr:1,mnoBreak:1,mnum:1,mobjDist:1,moMath:1,moMathPara:1,moMathParaPr:1,mopEmu:1,mphant:1,mphantPr:1,mplcHide:1,mpos:1,mr:1,mrad:1,mradPr:1,mrPr:1,msepChr:1,mshow:1,mshp:1,msPre:1,msPrePr:1,msSub:1,msSubPr:1,msSubSup:1,msSubSupPr:1,msSup:1,msSupPr:1,mstrikeBLTR:1,mstrikeH:1,mstrikeTLBR:1,mstrikeV:1,msub:1,msubHide:1,msup:1,msupHide:1,mtransp:1,mtype:1,mvertJc:1,mvfmf:1,mvfml:1,mvtof:1,mvtol:1,mzeroAsc:1,mzeroDesc:1,mzeroWid:1,nesttableprops:1,nextfile:1,nonesttables:1,objalias:1,objclass:1,objdata:1,object:1,objname:1,objsect:1,objtime:1,oldcprops:1,oldpprops:1,oldsprops:1,oldtprops:1,oleclsid:1,operator:1,panose:1,password:1,passwordhash:1,pgp:1,pgptbl:1,picprop:1,pict:1,pn:1,pnseclvl:1,pntext:1,pntxta:1,pntxtb:1,printim:1,'private':1,propname:1,protend:1,protstart:1,protusertbl:1,pxe:1,result:0,revtbl:1,revtim:1,rsidtbl:1,rxe:1,shp:1,shpgrp:1,shpinst:1,shppict:1,shprslt:1,shptxt:1,sn:1,sp:1,staticval:1,stylesheet:1,subject:1,sv:1,svb:1,tc:1,template:1,themedata:1,title:1,txe:1,ud:1,upr:1,userprops:1,wgrffmtfilter:1,windowcaption:1,writereservation:1,writereservhash:1,xe:1,xform:1,xmlattrname:1,xmlattrvalue:1,xmlclose:1,xmlname:1,xmlnstbl:1,xmlopen:1};
function rtfText(s){ var re=/\\([a-z]{1,32})(-?\d{1,10})?[ ]?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|[\r\n]+|(.)/gi, m, stack=[], ignorable=false, ucskip=1, curskip=0, out=[];
  var cp=new TextDecoder('windows-1252');
  while((m=re.exec(s))){ var word=m[1], arg=m[2], hex=m[3], ch=m[4], brace=m[5], tch=m[6];
    if(brace){ curskip=0; if(brace==='{') stack.push([ucskip,ignorable]); else if(brace==='}'){ var st=stack.pop()||[1,false]; ucskip=st[0]; ignorable=st[1]; } }
    else if(ch){ curskip=0; if(ch==='~'){ if(!ignorable) out.push(' '); } else if(ch==='{'||ch==='}'||ch==='\\'){ if(!ignorable) out.push(ch); } else if(ch==='*') ignorable=true; }
    else if(word){ curskip=0; if(RTF_DEST[word]===1) ignorable=true; else if(ignorable){} else if(word==='par'||word==='sect'||word==='page'||word==='line') out.push('\n\n'); else if(word==='tab'||word==='cell') out.push(' ');
      else if(word==='uc') ucskip=parseInt(arg,10)||1; else if(word==='u'){ var c=parseInt(arg,10); if(c<0) c+=0x10000; out.push(String.fromCharCode(c)); curskip=ucskip; }
      else if(word==='emdash') out.push('—'); else if(word==='endash') out.push('–'); else if(word==='lquote') out.push('‘'); else if(word==='rquote') out.push('’'); else if(word==='ldblquote') out.push('“'); else if(word==='rdblquote') out.push('”'); else if(word==='bullet') out.push('•'); }
    else if(hex){ if(curskip>0) curskip--; else if(!ignorable) out.push(cp.decode(new Uint8Array([parseInt(hex,16)]))); }
    else if(tch){ if(curskip>0) curskip--; else if(!ignorable) out.push(tch); } }
  return out.join(''); }
function loadRtf(blob){ return blob.arrayBuffer().then(function(buf){ var s=dec(buf,'latin1'), title=(/\{\\title\s+([^}]*)\}/.exec(s)||[])[1]||'', author=(/\{\\author\s+([^}]*)\}/.exec(s)||[])[1]||'';
  var t=rtfText(s); var r=plainParas(t); var out=byHeads(r); return {title:rtfText(title).trim(),author:rtfText(author).trim(),sections:out.sections,chapters:out.chapters,cover:''}; }); }

/* ---------- plain text, Markdown, HTML ---------- */
var CHAP=/^\s*((chapter|chap\.|part|book|volume|prologue|epilogue|introduction|preface|foreword|afterword|appendix|kapitel|chapitre|cap[ií]tulo|hoofstuk|глава|часть)\b.{0,70}|[IVXLCDM]{1,7}\.?|\d{1,3}\.?|[*\s]{3,})\s*$/i;
function plainParas(t){ t=t.replace(/\r\n?/g,'\n'); var paras=/\n[ \t]*\n/.test(t)?t.split(/\n[ \t]*\n/):t.split('\n');
  return paras.map(function(p){ p=p.replace(/\s+/g,' ').trim(); if(!p) return '';
    if(p.length<80&&CHAP.test(p)&&!/^[*\s]+$/.test(p)) return HEAD+p; return p; }).filter(Boolean); }
function loadTxt(blob){ return blob.arrayBuffer().then(function(buf){ var t=sniffText(buf), paras=plainParas(t);
  // Project Gutenberg header/footer
  var a=paras.findIndex(function(p){ return /\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG/i.test(p); }), b=paras.findIndex(function(p){ return /\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG/i.test(p); });
  var title=''; var tm=/^Title:\s*(.+)$/m.exec(t.slice(0,4000)); if(tm) title=tm[1].trim(); var am=/^Author:\s*(.+)$/m.exec(t.slice(0,4000));
  if(a>=0) paras=paras.slice(a+1,b>a?b:undefined);
  var out=byHeads(paras); return {title:title,author:am?am[1].trim():'',sections:out.sections,chapters:out.chapters,cover:''}; }); }
function loadMd(blob){ return blob.arrayBuffer().then(function(buf){ var t=sniffText(buf).replace(/\r\n?/g,'\n'), paras=[], buf2=[], fence=false, title='';
  function flush(){ var p=buf2.join(' ').replace(/\s+/g,' ').trim(); if(p) paras.push(p); buf2=[]; }
  t.split('\n').forEach(function(l){ if(/^\s*```/.test(l)){ flush(); fence=!fence; return; } if(fence){ buf2.push(l); return; }
    var h=/^\s*(#{1,6})\s+(.*)$/.exec(l); if(h){ flush(); var ht=strip(h[2]); if(!title&&h[1].length===1) title=ht; paras.push(HEAD+ht); return; }
    if(/^\s*$/.test(l)){ flush(); return; } if(/^\s*([-*+]|\d+\.)\s+/.test(l)){ flush(); buf2.push(strip(l.replace(/^\s*([-*+]|\d+\.)\s+/,''))); flush(); return; }
    if(/^\s*(---|\*\*\*|___)\s*$/.test(l)){ flush(); return; } buf2.push(strip(l.replace(/^\s*>\s?/,''))); }); flush();
  function strip(s){ return s.replace(/!\[[^\]]*\]\([^)]*\)/g,'').replace(/\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/[*_`~]{1,3}([^*_`~]+)[*_`~]{1,3}/g,'$1').replace(/<[^>]+>/g,''); }
  var out=byHeads(paras); return {title:title,author:'',sections:out.sections,chapters:out.chapters,cover:''}; }); }
function loadHtml(blob){ return blob.arrayBuffer().then(function(buf){ var s=sniffText(buf), imgs={}, n=0;
  var r=htmlParas(s,{img:function(el){ var src=el.getAttribute('src')||''; if(/^data:image\//.test(src)){ var k='d:'+(n++); imgs[k]=src; return k; } return null; }});
  var out=byHeads(r.paras); return {title:r.title,author:'',sections:out.sections,chapters:out.chapters,cover:'',imgs:imgLoader(function(k){ return fetch(imgs[k]).then(function(x){ return x.blob(); }); })}; }); }

/* ---------- dispatch ---------- */
var EXT={epub:'epub',kepub:'epub',pdf:'pdf',mobi:'mobi',azw:'mobi',azw3:'mobi',azw4:'mobi',prc:'mobi',pdb:'mobi',kf8:'mobi',fb2:'fb2',txt:'txt',text:'txt',log:'txt',csv:'txt',md:'md',markdown:'md',htm:'html',html:'html',xhtml:'html',docx:'docx',rtf:'rtf',cbz:'cbz',zip:'cbz'};
function kindOf(name,type){ var m=/\.([a-z0-9]+)$/i.exec(name||''), e=m?m[1].toLowerCase():'';
  if(/\.fb2\.zip$/i.test(name)) return 'cbz'; if(EXT[e]) return EXT[e];
  var t=type||''; if(t==='application/epub+zip') return 'epub'; if(t==='application/pdf') return 'pdf'; if(/mobipocket|amazon/.test(t)) return 'mobi';
  if(/fictionbook/.test(t)) return 'fb2'; if(/wordprocessingml/.test(t)) return 'docx'; if(/rtf/.test(t)) return 'rtf'; if(/html/.test(t)) return 'html'; if(/markdown/.test(t)) return 'md';
  if(/comicbook|cbz|zip/.test(t)) return 'cbz'; if(/^text\//.test(t)) return 'txt'; return ''; }
/* some files arrive with no useful name: look at the first bytes */
function sniff(blob){ return blob.slice(0,128).arrayBuffer().then(function(b){ var u=new Uint8Array(b), s=dec(u,'latin1');
  if(s.slice(0,5)==='%PDF-') return 'pdf'; if(s.slice(60,68)==='BOOKMOBI'||s.slice(60,68)==='TEXtREAd') return 'mobi';
  if(u[0]===0x50&&u[1]===0x4B){ if(/mimetypeapplication\/epub\+zip/.test(s)) return 'epub'; return 'zip'; }
  if(/^\s*<\?xml[^>]*>\s*<FictionBook/i.test(s)||/<FictionBook/.test(s)) return 'fb2'; if(/^\{\\rtf/.test(s)) return 'rtf'; if(/^\s*<(!doctype html|html)/i.test(s)) return 'html'; return ''; }); }
function load(blob,kind,name){
  if(kind==='epub') return loadEpub(blob); if(kind==='mobi') return loadMobi(blob); if(kind==='fb2') return loadFb2(blob);
  if(kind==='docx') return loadDocx(blob); if(kind==='rtf') return loadRtf(blob); if(kind==='md') return loadMd(blob); if(kind==='html') return loadHtml(blob);
  if(kind==='cbz'||kind==='zip') return JSZip.loadAsync(blob).then(function(z){ if(z.file('word/document.xml')) return loadDocx(blob); if(z.file('META-INF/container.xml')) return loadEpub(blob); return loadZip(blob,name); });
  return loadTxt(blob); }
return {load:load,kindOf:kindOf,sniff:sniff,htmlParas:htmlParas,IMG:IMG,HEAD:HEAD,shrink:shrink,_palmdoc:palmdoc,_rtf:rtfText};
})();
