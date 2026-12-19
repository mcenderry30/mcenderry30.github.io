/*!
 * Fold Reader 2.0 — reader, library, voice and insights
 * Copyright (c) 2026 Leigh McEnderry. All rights reserved.
 */
(function(){
'use strict';
var $=function(id){ return document.getElementById(id); };
var IMG=Formats.IMG, HEAD=Formats.HEAD, LAST=1e9, VCH=1500;

/* ---------- native bridge (Android) or web speech ---------- */
var NATIVE=!!window.AndroidTTS;
function nat(fn,a){ if(!NATIVE) return false; try{ if(typeof window.AndroidTTS[fn]!=='function') return false; window.AndroidTTS[fn](a); }catch(e){ return false; } return true; }
var NS={_v:null,_cb:{},_n:0,_vc:null,speaking:false,pending:false,
  getVoices:function(){ if(!this._v){ try{ this._v=JSON.parse(window.AndroidTTS.getVoices()).map(function(v){ return {name:v.name,voiceURI:v.name,lang:v.lang,localService:v.local}; }); }catch(e){ this._v=[]; } if(!this._v.length) this._v=null; } return this._v||[]; },
  speak:function(u){ var id='u'+(++this._n); this._cb[id]=u; this.speaking=true; try{ window.AndroidTTS.speak(u.text,id,u.rate||1,u.pitch||1,u.volume==null?1:u.volume,u.voice?u.voice.name:'',u.lang||''); }catch(e){ delete this._cb[id]; if(u.onerror) u.onerror({error:'synthesis-failed'}); } },
  cancel:function(){ this._cb={}; this.speaking=false; try{ window.AndroidTTS.stop(); }catch(e){} },
  addEventListener:function(t,f){ this._vc=f; } };
window.__tts=function(id,ev){ if(ev==='ready'){ NS._v=null; if(NS._vc) NS._vc(); return; } var u=NS._cb[id]; if(!u) return; delete NS._cb[id]; NS.speaking=Object.keys(NS._cb).length>0;
  if(ev==='end'){ if(u.onend) u.onend({}); } else if(u.onerror) u.onerror({error:ev}); };
var synth=NATIVE?NS:(('speechSynthesis' in window)?window.speechSynthesis:null);
if(window.pdfjsLib){ try{ pdfjsLib.GlobalWorkerOptions.workerSrc='pdf.worker.min.js'; }catch(e){} }
function ext(url){ if(NATIVE&&typeof window.AndroidTTS.openExternal==='function'){ try{ window.AndroidTTS.openExternal(url); return; }catch(e){} } try{ window.open(url,'_blank','noopener'); }catch(e){} }

/* ---------- saved preferences ---------- */
var LS={ get:function(k,d){ try{ var v=localStorage.getItem(k); return v==null?d:JSON.parse(v); }catch(e){ return d; } },
         set:function(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} } };
var DEF={voiceURI:'',lang:'',rate:1,pitch:1,volume:1,gap:150,sleep:0,awake:true,follow:true,readHeads:true,art:'rotate',artStyle:'pencil',autoLock:true,
  font:'literata',size:19,lh:1.6,para:0.6,indent:0,ls:0,bold:false,justify:false,hyph:true,
  mode:'paged',anim:'curl',dual:true,mx:24,my:22,tap:'lr',volKeys:true,statusBar:true,miniPlayer:false,pdfMode:'reflow',
  theme:'auto',cBg:'#f6efe2',cFg:'#2b2b2b',bright:1,warm:0,grayCovers:false,
  goalMin:20,goalBooks:12,autoSpeed:40,libSort:'recent',libView:'grid',libFilter:'all',trTo:''};
var set=Object.assign({},DEF,LS.get('fr.settings',{}));
if(set.flip===false&&!LS.get('fr.migrated',0)){ set.anim='none'; } delete set.flip;
if(set.margin){ set.mx={narrow:12,normal:24,wide:48}[set.margin]||24; delete set.margin; }
if(set.font==='serif') set.font='literata'; if(set.font==='sans') set.font='atkinson';
function saveSet(){ LS.set('fr.settings',set); }
var PRESETS={ natural:{rate:1,pitch:1,gap:150}, story:{rate:0.85,pitch:0.9,gap:450}, deep:{rate:0.95,pitch:0.65,gap:200}, bright:{rate:1.05,pitch:1.35,gap:150}, brisk:{rate:1.5,pitch:1,gap:50} };
var FONTS={literata:['Literata','"Literata",Georgia,serif'],merri:['Merriweather','"Merriweather",Georgia,serif'],garamond:['Garamond','"EB Garamond",Garamond,Georgia,serif'],
  georgia:['Georgia','Georgia,"Times New Roman",serif'],atkinson:['Atkinson','"Atkinson Hyperlegible",system-ui,sans-serif'],lexend:['Lexend','"Lexend",system-ui,sans-serif'],
  dyslexic:['OpenDyslexic','"OpenDyslexic",sans-serif'],system:['System sans','system-ui,Roboto,"Segoe UI",sans-serif'],mono:['Monospace','ui-monospace,"Roboto Mono",Menlo,monospace']};
var THEMES=[['auto','Follow phone','#E9E8E1','#181817'],['paper','Paper','#E9E8E1','#1B1B1A'],['white','White','#FFFFFF','#141414'],['sepia','Sepia','#F4ECD8','#3B2F20'],
  ['sage','Sage','#E4EBDD','#1F2A1C'],['slate','Slate','#2D3034','#D9DCE0'],['night','Night','#181817','#DCDBD4'],['black','Black','#000000','#BDBDB8'],['custom','Your own','','']];
var HLC={yellow:'Yellow',green:'Green',blue:'Blue',pink:'Pink',under:'Underline'};

/* ---------- storage: books, pictures, fonts ---------- */
var db=null, mem=[];
function idb(){ return new Promise(function(res){ try{ var r=indexedDB.open('fold-reader',3);
  r.onupgradeneeded=function(){ var d=r.result; ['books','art','fonts'].forEach(function(s){ if(!d.objectStoreNames.contains(s)) d.createObjectStore(s,{keyPath:'id'}); }); };
  r.onsuccess=function(){ db=r.result; res(); }; r.onerror=function(){ res(); }; r.onblocked=function(){ res(); };
 }catch(e){ res(); } }); }
function storeAll(name){ return new Promise(function(res){ if(!db) return res(name==='books'?mem.slice():[]); try{ var q=db.transaction(name).objectStore(name).getAll();
  q.onsuccess=function(){ res(q.result||[]); }; q.onerror=function(){ res([]); }; }catch(e){ res([]); } }); }
function storePut(name,v){ if(!db) return; try{ db.transaction(name,'readwrite').objectStore(name).put(v); }catch(e){} }
function storeDel(name,id){ if(!db) return; try{ db.transaction(name,'readwrite').objectStore(name).delete(id); }catch(e){} }
var putTimers={};
function dbPut(b,now){ var i=mem.findIndex(function(x){ return x.id===b.id; }); if(i<0) mem.push(b); else mem[i]=b;
  if(!db||b.sample) return; clearTimeout(putTimers[b.id]);
  if(now) storePut('books',b); else putTimers[b.id]=setTimeout(function(){ delete putTimers[b.id]; storePut('books',b); },1200); }
function flushPuts(){ Object.keys(putTimers).forEach(function(id){ clearTimeout(putTimers[id]); delete putTimers[id]; var b=mem.find(function(x){ return x.id===id; }); if(b) storePut('books',b); }); }
function dbDel(id){ mem=mem.filter(function(x){ return x.id!==id; }); storeDel('books',id); }

/* ---------- the built-in guide ---------- */
var SAMPLE={ id:'sample', sample:true, kind:'sample', name:'How Fold Reader works', author:'Fold Reader', pos:LS.get('fr.samplePos',{page:1,sent:0}), marks:[], annos:[],
 sections:[
 HEAD+"Welcome\n\nThis short guide is a sample, so you can try the reader before you add a book of your own. Tap the right side of the page to turn forward and the left side to go back. A swipe works too, and so do the volume buttons on your phone.\n\nTap the middle of the page to hide everything except the book. Tap the middle again to bring the menus back.\n\nPinch the page with two fingers to make the text bigger or smaller. Slide a finger up or down along the left edge of the page to make the screen brighter or dimmer.\n\nPress the round play button and a voice reads the book aloud. The sentence being spoken is marked, and the pages turn by themselves to follow it.",
 HEAD+"Your library\n\nOpen the library and tap Choose books. Pick EPUB, PDF, Kindle MOBI and AZW3, FB2, Word, RTF, HTML, Markdown, plain text or CBZ comic files, as many as you like. Books bought from the Kindle store are locked by Amazon and cannot be opened by any other app, but your own Kindle files and free books open fine.\n\nSearch the library, sort it by title, author or progress, and sort books into collections. Press and hold a cover to rename the book, mark it finished or put it in a collection.\n\nEvery book remembers the page where you stopped, on this device.",
 HEAD+"Marking and looking up\n\nPress and hold any word. A panel opens with the word and its sentence. Define looks the word up in a dictionary, Wikipedia gives a short article, and Translate turns the word or the whole sentence into another language. These lookups need an internet connection.\n\nIn the same panel you can highlight the sentence in one of four colours or underline it, and write a note. Every word you define is kept in the Vocabulary builder on the Insights screen, with the sentence you found it in, and you can practise them with flashcards.\n\nThe ribbon at the top of the page sets a bookmark. The list button opens the contents, your bookmarks and your notes. The magnifying glass searches the whole book.",
 HEAD+"Making it yours\n\nThe Aa button changes the page: nine typefaces including OpenDyslexic, or a font file of your own, text size, line spacing, paragraph spacing, indents, margins, justified text and hyphenation.\n\nUnder Layout you choose between turning pages and continuous scrolling, how a page turns, and two columns when your phone is unfolded. Under Colour there are eight page colours, your own colours, a brightness control and a warm light for night reading.\n\nThe More menu has X-Ray, which lists the people and places a book mentions and where; auto scroll for hands-free reading; and a sleep screen that covers the phone with pencil drawings while the voice keeps reading.\n\nThe Insights screen counts the time you spend reading, keeps your daily streak and a goal for the year, and lets you back up everything you have marked."
 ]};

/* ---------- state ---------- */
var books=[], cur={book:null,doc:null,sections:null,chapters:null,imgs:null,comic:false,pages:1,page:1,sents:[],idx:0,lens:[],cum:[],total:0,pre:[],stot:0,zoom:1},
    playing=false, token=0, gapTimer=null, errs=0, live=[];
var sleepAt=0, sleepTick=null, wake=null, textCache={}, cacheOrder=[], locked=false, viewNow='shelf';
var pg={on:false,screen:0,screens:1,step:0,map:[],W:0,G:0};

/* ---------- sentences ---------- */
var SENT=/[^.!?…]+[.!?…]+["')\]”’]*\s*|[^.!?…]+$/g;
var segm=null; try{ if(window.Intl&&Intl.Segmenter) segm=new Intl.Segmenter(undefined,{granularity:'sentence'}); }catch(e){}
var WORDY=/[A-Za-z0-9À-￿]/;
function segment(text){ var out=[]; (text||'').split(/\n{2,}/).forEach(function(p,pi){
  if(p.charAt(0)===IMG){ out.push({img:p.slice(1).trim(),para:pi,text:''}); return; }
  var h=false; if(p.charAt(0)===HEAD){ h=true; p=p.slice(1); }
  p=p.replace(/\s+/g,' ').trim(); if(!p) return;
  var parts; if(h) parts=[p]; else if(segm){ parts=[]; var it=segm.segment(p)[Symbol.iterator](), r; while(!(r=it.next()).done) parts.push(r.value.segment); }
  else parts=p.match(SENT)||[p];
  parts.forEach(function(t){ t=t.trim(); if(t&&WORDY.test(t)) out.push({text:t,para:pi,h:h}); }); });
  return out; }
function chunk(t){ if(t.length<=240) return [t]; var out=[], buf='';
  t.split(/\s+/).forEach(function(w){ if((buf+' '+w).length>220||(buf.length>120&&/[,;:]$/.test(buf))){ out.push(buf); buf=w; } else buf=buf?buf+' '+w:w; });
  if(buf) out.push(buf); return out; }

/* ---------- PDF text ---------- */
function pdfPageText(doc,n){ return doc.getPage(n).then(function(p){ return p.getTextContent(); }).then(function(tc){
  var out='', lastY=null, lastH=10;
  tc.items.forEach(function(it){ if(typeof it.str!=='string') return;
    var y=it.transform?it.transform[5]:0, h=it.height||lastH;
    if(it.str.trim()===''){ if(out&&!/\s$/.test(out)) out+=' '; return; }
    if(lastY!==null){ var dy=Math.abs(y-lastY);
      if(dy>h*1.9){ out=out.replace(/\s+$/,'')+'\n\n'; }
      else if(dy>h*0.5){ if(/[A-Za-zÀ-ɏ]-$/.test(out)) out=out.slice(0,-1); else if(!/\s$/.test(out)) out+=' '; } }
    out+=it.str; lastY=y; lastH=h; });
  return out; }); }
function pdfCover(doc){ return doc.getPage(1).then(function(p){ var v=p.getViewport({scale:1}); v=p.getViewport({scale:240/v.width});
  var c=document.createElement('canvas'); c.width=Math.round(v.width); c.height=Math.round(v.height);
  return p.render({canvasContext:c.getContext('2d'),viewport:v}).promise.then(function(){ return c.toDataURL('image/jpeg',.72); }); }); }
function pdfOutline(doc){ return doc.getOutline().then(function(ol){ var out=[]; if(!ol) return out; var chain=Promise.resolve();
  (function walk(items,lv){ items.forEach(function(it){ chain=chain.then(function(){ var d=it.dest; return (typeof d==='string'?doc.getDestination(d):Promise.resolve(d)).then(function(dd){
      if(!dd||!dd[0]) return; return doc.getPageIndex(dd[0]).then(function(i){ out.push({title:(it.title||'').trim().slice(0,80)||'Untitled',level:Math.min(lv,3),page:i+1,para:0}); }); }).catch(function(){}); });
    if(it.items&&it.items.length) walk(it.items,lv+1); }); })(ol,0);
  return chain.then(function(){ out.sort(function(a,b){ return a.page-b.page; }); return out; }); }).catch(function(){ return []; }); }
function pdfOriginal(){ return !!(cur.doc&&set.pdfMode==='original'); }

/* ---------- opening a book ---------- */
function getPage(n){ if(cur.sections) return Promise.resolve(cur.sections[n-1]||''); if(cur.doc) return pdfPageText(cur.doc,n); return Promise.resolve(''); }
function useSections(secs){ cur.sections=secs; cur.pages=secs.length; cur.lens=secs.map(function(s){ return s.replace(/[^\n]*/g,'').length; });
  cur.cum=[]; var a=0; cur.lens.forEach(function(l){ cur.cum.push(a); a+=l; }); cur.total=a; }
function cacheText(id,r){ textCache[id]=r; cacheOrder=cacheOrder.filter(function(x){ return x!==id; }); cacheOrder.push(id);
  while(cacheOrder.length>3){ var old=cacheOrder.shift(); if(textCache[old]&&textCache[old].imgs&&textCache[old].imgs.free) textCache[old].imgs.free(); delete textCache[old]; } }
var ERRS={drm:'This book is locked with DRM (copy protection), so only the store’s own app can open it.',huff:'This Kindle file uses a compression this reader does not support yet. Try an EPUB or AZW3 copy.',
  nozip:'The EPUB engine did not load. Reopen the app.',empty:'This file has no text the reader can show.',bad:'This file could not be opened. It may be damaged.'};
function openBook(b){ pause(); stopAuto(); sheet(null); status('Opening…'); hideBackPill();
  cur={book:b,doc:null,sections:null,chapters:null,imgs:null,comic:false,pages:1,page:1,sents:[],idx:0,lens:[],cum:[],total:0,pre:[],stot:0,zoom:1};
  var kind=b.kind||'pdf', ready, lp=LS.get('fr.pos',{})[b.id]; if(lp&&!b.sample){ b.pos={page:lp.page,sent:lp.sent}; if(lp.prog!=null) b.prog=lp.prog; } b.opened=Date.now(); if(!b.marks) b.marks=[]; if(!b.annos) b.annos=[];
  if(b.sample){ useSections(b.sections); cur.chapters=b.sections.map(function(s,i){ return {title:s.split('\n')[0].replace(HEAD,''),level:0,page:i+1,para:0}; }); ready=Promise.resolve(); }
  else if(kind==='pdf'){ if(!window.pdfjsLib){ status('The PDF engine did not load. Reopen the app.'); return Promise.resolve(); }
    ready=b.blob.arrayBuffer().then(function(buf){ return pdfjsLib.getDocument({data:buf}).promise; })
      .then(function(doc){ if(cur.book!==b) return; cur.doc=doc; cur.pages=doc.numPages; b.pages=doc.numPages;
        if(!b.cover) pdfCover(doc).then(function(u){ b.cover=u; dbPut(b); shelf(); }).catch(function(){});
        doc.getMetadata().then(function(m){ var i=m&&m.info||{}; if(i.Title&&!b.titled&&String(i.Title).trim().length>2&&!/^(untitled|microsoft word)/i.test(i.Title)){ b.name=String(i.Title).trim(); b.titled=true; }
          if(i.Author&&!b.author) b.author=String(i.Author).trim(); dbPut(b); shelf(); }).catch(function(){});
        return pdfOutline(doc).then(function(ch){ cur.chapters=ch; }); }); }
  else { ready=(textCache[b.id]?Promise.resolve(textCache[b.id]):Formats.load(b.blob,kind,b.file||b.name))
      .then(function(r){ cacheText(b.id,r); if(cur.book!==b) return;
        if(r.title&&!b.titled){ b.name=r.title; } b.titled=true; if(r.author&&!b.author) b.author=r.author; if(r.cover&&!b.cover) b.cover=r.cover; if(r.lang) b.lang=r.lang;
        useSections(r.sections); cur.chapters=r.chapters; cur.imgs=r.imgs||null; cur.comic=!!r.comic; b.pages=r.sections.length; b.total=cur.total; }); }
  return ready.then(function(){ if(cur.book!==b) return; var pos=b.pos||{page:1,sent:0}; return loadPage(pos.page||1,pos.sent||0); })
    .then(function(){ status(''); dbPut(b,true); shelf(); })
    .catch(function(e){ if(window.console) console.error(e); useSections(['']); cur.page=1; cur.sents=[]; cur.idx=0; render();
      status(ERRS[e&&e.message]||(kind==='epub'?'This EPUB could not be opened. It may be damaged or copy-protected.':'This file could not be opened. It may be damaged or password protected.')); }); }

/* ---------- where we are ---------- */
function charAt(page,idx){ if(!cur.sections) return page; var base=cur.cum[page-1]||0, len=cur.lens[page-1]||0;
  if(page===cur.page&&cur.stot) return base+(cur.pre[Math.min(idx,cur.pre.length-1)]||0)/cur.stot*len; return base; }
function vpage(page,idx){ if(!cur.sections||cur.comic) return page; return Math.floor(charAt(page,idx)/VCH)+1; }
function vtotal(){ if(!cur.sections||cur.comic) return cur.pages; return Math.max(1,Math.ceil(cur.total/VCH)); }
function frac(){ if(!cur.sections||cur.comic) return cur.pages>1?(cur.page-1+(cur.sents.length?cur.idx/cur.sents.length:0))/cur.pages:0; return cur.total?charAt(cur.page,cur.idx)/cur.total:0; }
function locateV(v){ if(!cur.sections||cur.comic) return {page:Math.max(1,Math.min(cur.pages,v)),f:0}; var c=(v-1)*VCH, i=0;
  while(i<cur.cum.length-1&&cur.cum[i+1]<=c) i++; var len=cur.lens[i]||1; return {page:i+1,f:Math.max(0,Math.min(1,(c-cur.cum[i])/len))}; }
function chapterAt(page,para){ var ch=cur.chapters||[], best=-1; for(var i=0;i<ch.length;i++){ if(ch[i].page<page||(ch[i].page===page&&(ch[i].para||0)<=para)) best=i; } return best; }
function curPara(){ var s=cur.sents[cur.idx]; return s?s.para:0; }
function speedCpm(){ return playing?15*60*set.rate:Math.max(400,Math.min(4000,LS.get('fr.cpm',1050))); }
function fmtMin(m){ m=Math.round(m); if(m<1) return 'under a minute'; if(m<60) return m+' min'; return Math.floor(m/60)+' h '+(m%60)+' min'; }
function timeLeftChapter(){ if(!cur.sections) return ''; var ci=chapterAt(cur.page,curPara()), ch=cur.chapters||[], here=charAt(cur.page,cur.idx), end=cur.total;
  if(ci>=0&&ch[ci+1]) end=(cur.cum[ch[ci+1].page-1]||0); else if(ci<0&&ch[0]&&ch[0].page>cur.page) end=cur.cum[ch[0].page-1];
  var m=(end-here)/speedCpm(); return (ci>=0&&ch[ci+1]?fmtMin(m)+' left in chapter':fmtMin((cur.total-here)/speedCpm())+' left in book'); }
function timeLeftBook(){ if(cur.sections) return fmtMin((cur.total-charAt(cur.page,cur.idx))/speedCpm())+' left in book';
  if(cur.doc) return ''; return ''; }

/* ---------- drawing the page ---------- */
var relayT=null;
function relayoutSoon(){ clearTimeout(relayT); relayT=setTimeout(function(){ if(!pg.on) return; var keep=firstOnScreen(pg.screen); layout(); showIdx(keep,false); meta(); },120); }
function render(){ var box=$('text'), page=$('page'); box.textContent=''; box.style.transform=''; page.scrollTop=0;
  if(pdfOriginal()){ renderPdf(); layout(); meta(); return; }
  var p=null, last=-1;
  cur.sents.forEach(function(s,i){
    if(s.img){ var f=document.createElement('figure'); f.className='fig'+(cur.comic?' comic':'')+(cur.comic&&cur.zoom>1?' zoom':''); f.dataset.i=i; var im=document.createElement('img'); im.alt=''; im.decoding='async';
      if(cur.comic&&cur.zoom>1) im.style.width=(cur.zoom*100)+'%';
      f.appendChild(im); box.appendChild(f); p=null; last=-1;
      if(cur.imgs) cur.imgs(s.img).then(function(u){ if(u){ im.onload=relayoutSoon; im.src=u; } else f.remove(); }); else f.remove(); return; }
    if(s.para!==last||!p){ p=document.createElement(s.h?'h3':'p'); if(s.h) p.className='hd'; box.appendChild(p); last=s.para; }
    var sp=document.createElement('span'); sp.className='s'; sp.dataset.i=i; sp.textContent=s.text+' '; p.appendChild(sp); });
  if(!cur.sents.length){ var e=document.createElement('p'); e.className='empty'; e.textContent=cur.doc?'This page has no text the voice can read. It may be a scanned picture: switch PDF pages to Original layout under Aa → Layout.':'This page is empty.'; box.appendChild(e); }
  if(cur.page<cur.pages){ var nv=document.createElement('div'); nv.className='secnav'; var nb=document.createElement('button'); nb.className='btn'; nb.textContent='Continue ›';
    nb.addEventListener('click',function(e){ e.stopPropagation(); turn(cur.page+1,0); }); nv.appendChild(nb); box.appendChild(nv); }
  paintAnnos(); layout(); }
function layout(){ var page=$('page'), t=$('text');
  pg.on=set.mode==='paged'&&!pdfOriginal()&&!(cur.comic&&cur.zoom>1);
  page.classList.toggle('paged',pg.on);
  var de=document.documentElement;
  if(!pg.on){ t.style.width=''; t.style.height=''; t.style.columnWidth=''; t.style.columnGap=''; t.style.transform=''; pg.screens=1; pg.screen=0; pg.map=[];
    de.style.setProperty('--fullh',Math.max(200,page.clientHeight-8)+'px'); return; }
  var cs=getComputedStyle(page), pl=parseFloat(cs.paddingLeft)||0, pr=parseFloat(cs.paddingRight)||0, pt=parseFloat(cs.paddingTop)||0, pb=parseFloat(cs.paddingBottom)||0;
  var W=Math.max(100,page.clientWidth-pl-pr), H=Math.max(100,page.clientHeight-pt-pb), cols=(set.dual&&!cur.comic&&(W-Math.max(16,pl+pr))/2>=set.size*16)?2:1, G=Math.max(16,pl+pr);
  var colW=(W-(cols-1)*G)/cols; pg.W=W; pg.G=G; pg.step=W+G; pg.cols=cols;
  t.style.width=W+'px'; t.style.height=H+'px'; t.style.columnWidth=(colW-0.5)+'px'; t.style.columnGap=G+'px'; t.style.columnCount=cols;
  de.style.setProperty('--colh',(H-8)+'px'); de.style.setProperty('--fullh',(H-4)+'px');
  t.style.transform='translateX(0px)';
  var tr=t.getBoundingClientRect(), right=0;
  var kids=t.children; for(var k=kids.length-1;k>=0&&k>=kids.length-3;k--){ var rr=kids[k].getClientRects(); for(var j=0;j<rr.length;j++) right=Math.max(right,rr[j].right-tr.left); }
  pg.screens=Math.max(1,Math.floor((right-2)/pg.step)+1);
  pg.map=[]; var els=t.querySelectorAll('[data-i]');
  for(var i=0;i<els.length;i++){ var r=els[i].getClientRects()[0]; pg.map[+els[i].dataset.i]=r?Math.max(0,Math.floor((r.left-tr.left+2)/pg.step)):0; }
  for(var x=1;x<cur.sents.length;x++) if(pg.map[x]==null) pg.map[x]=pg.map[x-1]||0;
  setScreen(Math.min(pg.screen,pg.screens-1)); }
function setScreen(s){ pg.screen=Math.max(0,Math.min(pg.screens-1,s)); if(pg.on) $('text').style.transform='translateX('+(-pg.screen*pg.step)+'px)'; }
function firstOnScreen(s){ if(!pg.on) return firstVisible(); for(var i=0;i<cur.sents.length;i++) if(pg.map[i]===s) return i;
  for(var j=cur.sents.length-1;j>=0;j--) if(pg.map[j]<s) return j; return 0; }
function firstVisible(){ var page=$('page'), pr=page.getBoundingClientRect(), els=$('text').querySelectorAll('[data-i]');
  for(var i=0;i<els.length;i++){ var r=els[i].getBoundingClientRect(); if(r.bottom>pr.top+12) return +els[i].dataset.i; } return cur.idx; }
function visibleRange(){ if(pdfOriginal()||!cur.sents.length) return [0,cur.sents.length]; if(pg.on){ var a=-1,b=-1; for(var i=0;i<cur.sents.length;i++) if(pg.map[i]===pg.screen){ if(a<0) a=i; b=i; } return a<0?[cur.idx,cur.idx]:[a,b]; }
  var page=$('page'), pr=page.getBoundingClientRect(), els=$('text').querySelectorAll('[data-i]'), lo=-1, hi=-1;
  for(var k=0;k<els.length;k++){ var r=els[k].getBoundingClientRect(); if(r.bottom>pr.top&&r.top<pr.bottom){ if(lo<0) lo=+els[k].dataset.i; hi=+els[k].dataset.i; } }
  return lo<0?[cur.idx,cur.idx]:[lo,hi]; }
function showIdx(i,smooth){ if(pdfOriginal()) return; if(pg.on){ setScreen(pg.map[i]||0); return; }
  var el=$('text').querySelector('[data-i="'+i+'"]'); if(el){ try{ el.scrollIntoView({block:i===0?'start':'center',behavior:smooth?'smooth':'auto'}); }catch(e){} if(i===0) $('page').scrollTop=0; } }
function mark(scroll){ var old=$('text').querySelector('.now'); if(old) old.classList.remove('now');
  var el=$('text').querySelector('.s[data-i="'+cur.idx+'"]'); if(!el) return; el.classList.add('now');
  if(!scroll||!set.follow||locked) return;
  if(pg.on){ var s=pg.map[cur.idx]||0; if(s!==pg.screen){ if(document.visibilityState==='hidden') setScreen(s); else flipTo(s>pg.screen?1:-1,function(){ setScreen(s); }); } }
  else { var pr=$('page').getBoundingClientRect(), r=el.getBoundingClientRect(); if(r.top<pr.top+20||r.bottom>pr.bottom-40){ try{ el.scrollIntoView({block:'center',behavior:'smooth'}); }catch(e){} } } }

/* PDF pages and comics in their original look */
var pdfRenderTok=0;
function renderPdf(){ var box=$('text'), wrap=document.createElement('div'); wrap.className='pdfwrap'; box.appendChild(wrap);
  var c=document.createElement('canvas'); if(set.theme==='night'||set.theme==='black'||set.theme==='slate'||(set.theme==='auto'&&darkSys())) c.className='inv'; wrap.appendChild(c);
  var my=++pdfRenderTok, n=cur.page;
  cur.doc.getPage(n).then(function(p){ if(my!==pdfRenderTok) return; var page=$('page'), avail=Math.max(200,page.clientWidth-2*set.mx), v1=p.getViewport({scale:1});
    var scale=avail/v1.width*cur.zoom, dpr=Math.min(2.5,window.devicePixelRatio||1), v=p.getViewport({scale:scale*dpr});
    c.width=Math.floor(v.width); c.height=Math.floor(v.height); c.style.width=Math.floor(v.width/dpr)+'px'; c.style.height=Math.floor(v.height/dpr)+'px';
    return p.render({canvasContext:c.getContext('2d'),viewport:v}).promise; }).catch(function(){}); }

/* ---------- labels ---------- */
function meta(){ var b=cur.book, name=b?b.name:'Fold Reader', vp=vpage(cur.page,cur.idx), vt=vtotal(), pct=Math.round(frac()*100);
  var ci=chapterAt(cur.page,curPara()), chap=ci>=0?cur.chapters[ci].title:'';
  $('bookTitle').textContent=name;
  var tl=cur.sections&&!cur.comic?timeLeftChapter():'';
  $('bookSub').textContent=(chap?chap+' · ':'')+'p. '+vp+' of '+vt+' · '+pct+'%';
  $('seek').max=vt; if(!seeking) $('seek').value=vp; $('pgNow').textContent=vp; $('pgMax').textContent=vt;
  $('lockTitle').textContent=name; $('lockSub').textContent=(playing?'Reading aloud · ':'')+'p. '+vp+' of '+vt;
  $('footL').textContent=chap||name; footRight(vp,vt,pct,tl);
  var vr=visibleRange(), marked=!!(b&&(b.marks||[]).some(function(m){ return m.page===cur.page&&m.sent>=vr[0]&&m.sent<=vr[1]; }));
  $('bm').setAttribute('aria-pressed',marked?'true':'false'); $('bm').setAttribute('aria-label',marked?'Remove bookmark':'Bookmark this page'); }
var battery=null;
try{ if(navigator.getBattery) navigator.getBattery().then(function(b){ battery=b; b.addEventListener('levelchange',function(){ meta(); }); }).catch(function(){}); }catch(e){}
function footRight(vp,vt,pct,tl){ var d=new Date(), clock=d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
  var parts=[tl||(vp+' / '+vt),pct+'%',clock]; if(battery) parts.push(Math.round(battery.level*100)+'%'+(battery.charging?'+':''));
  $('footR').textContent=parts.join(' · '); }
setInterval(function(){ if(cur.book) meta(); },30000);

/* ---------- moving through the book ---------- */
function savePos(){ var b=cur.book; if(!b) return; b.pos={page:cur.page,sent:cur.idx}; b.prog=Math.round(frac()*1000)/10;
  if(cur.page>=cur.pages&&(pg.on?pg.screen>=pg.screens-1:cur.idx>=cur.sents.length-2)&&!b.finished&&!b.sample&&cur.pages>0){ b.finished=true; b.finishedAt=Date.now(); b.prog=100; toast('Finished! Well done.'); }
  if(b.sample) LS.set('fr.samplePos',b.pos); else { dbPut(b); var P=LS.get('fr.pos',{}); P[b.id]={page:b.pos.page,sent:b.pos.sent,prog:b.prog,fin:!!b.finished}; LS.set('fr.pos',P); } LS.set('fr.last',b.id); }
function loadPage(n,idx){ n=Math.max(1,Math.min(cur.pages,n)); var my=++loadTok;
  return getPage(n).then(function(t){ if(my!==loadTok) return; cur.page=n; cur.sents=segment(t);
    cur.pre=[]; var a=0; cur.sents.forEach(function(s){ cur.pre.push(a); a+=s.text.length; }); cur.stot=a;
    var last=idx===LAST; if(idx&&typeof idx==='object'){ var f=idx.f||0, k=0; while(k<cur.sents.length-1&&cur.pre[k+1]/Math.max(1,cur.stot)<=f) k++; idx=k; }
    if(last) idx=cur.sents.length-1;
    cur.idx=Math.max(0,Math.min(cur.sents.length-1,idx||0)); pg.screen=0; render();
    if(last&&pg.on){ setScreen(pg.screens-1); cur.idx=firstOnScreen(pg.screen); } else showIdx(cur.idx,false);
    mark(false); meta(); savePos(); poke(); })
  .catch(function(){ cur.page=n; cur.sents=[]; cur.idx=0; render(); meta(); }); }
var loadTok=0;
function turn(n,idx){ token++; clearTimeout(gapTimer); if(synth) synth.cancel();
  var dir=n>cur.page?1:(n<cur.page?-1:0);
  return flipTo(dir,function(){ return loadPage(n,idx); }).then(function(){ if(playing) speak(); }); }
function syncFromScreen(){ cur.idx=firstOnScreen(pg.screen); if(playing){ speak(); } else { mark(false); savePos(); } meta(); }
var lastFlip=0;
function learnSpeed(){ var now=Date.now(), dt=now-lastFlip; lastFlip=now; if(playing||dt<4000||dt>180000||!pg.on) return;
  var r=visibleRange(), ch=0; for(var i=r[0];i<=r[1]&&i<cur.sents.length;i++) ch+=cur.sents[i].text.length; if(ch<200) return;
  var cpm=ch/(dt/60000), old=LS.get('fr.cpm',1050); LS.set('fr.cpm',Math.max(300,Math.min(4000,old*0.85+cpm*0.15))); }
function nextScreen(){ poke(); stats.pages(); learnSpeed();
  if(pg.on){ if(pg.screen<pg.screens-1) return flipTo(1,function(){ setScreen(pg.screen+1); syncFromScreen(); }); }
  else if(!atBottom()){ $('page').scrollBy({top:$('page').clientHeight*0.9,behavior:'smooth'}); return Promise.resolve(); }
  if(cur.page<cur.pages) return turn(cur.page+1,0); toast('End of the book'); return Promise.resolve(); }
function prevScreen(){ poke();
  if(pg.on&&pg.screen>0){ return flipTo(-1,function(){ setScreen(pg.screen-1); syncFromScreen(); }); }
  if(!pg.on){ var pe=$('page'); if(pe.scrollTop>4){ pe.scrollBy({top:-pe.clientHeight*0.9,behavior:'smooth'}); return Promise.resolve(); } }
  if(cur.page>1) return turn(cur.page-1,LAST); return Promise.resolve(); }
function atBottom(){ var p=$('page'); return p.scrollTop+p.clientHeight>=p.scrollHeight-6; }
/* jumps you can come back from */
var backPos=null, backT=null;
function jump(page,sent){ sheet(null); if(cur.book){ backPos={page:cur.page,sent:cur.idx,vp:vpage(cur.page,cur.idx)}; }
  return turn(page,sent||0).then(function(){ if(backPos&&(backPos.page!==cur.page||Math.abs(backPos.sent-cur.idx)>3)) showBackPill(); }); }
function jumpPara(page,para){ return jump(page,{para:para}); }
function showBackPill(){ var p=$('backPill'); p.textContent='‹ Back to p. '+backPos.vp; p.hidden=false; clearTimeout(backT); backT=setTimeout(hideBackPill,20000); }
function hideBackPill(){ $('backPill').hidden=true; clearTimeout(backT); }
$('backPill').addEventListener('click',function(){ var b=backPos; hideBackPill(); if(b){ backPos=null; turn(b.page,b.sent); } });

/* page-turn effects */
var flipEnd=null, FLIP_MS=620, FLIP_EASE='cubic-bezier(.42,.08,.32,1)';
function leafOf(){ var pgEl=$('page'), w=document.createElement('div'), c=pgEl.cloneNode(true); w.className='leaf';
  c.removeAttribute('id'); [].forEach.call(c.querySelectorAll('[id]'),function(e){ e.removeAttribute('id'); });
  [].forEach.call(c.querySelectorAll('canvas'),function(cv){ cv.remove(); }); w.appendChild(c);
  var sh=document.createElement('div'); sh.className='shade'; var gl=document.createElement('div'); gl.className='gloss'; w.appendChild(sh); w.appendChild(gl);
  flipBox().appendChild(w); c.scrollTop=pgEl.scrollTop; return w; }
function flipBox(){ var b=$('flipbox'), pgEl=$('page'); if(!b){ b=document.createElement('div'); b.id='flipbox'; b.className='flipbox'; pgEl.parentNode.appendChild(b); }
  b.style.left=pgEl.offsetLeft+'px'; b.style.top=pgEl.offsetTop+'px'; b.style.width=pgEl.offsetWidth+'px'; b.style.height=pgEl.offsetHeight+'px'; return b; }
function shadeOver(){ var d=document.createElement('div'); d.className='dropshade'; d.style.cssText='left:0;top:0;width:100%;height:100%'; flipBox().appendChild(d); return d; }
function flipTo(dir,change){ if(flipEnd) flipEnd();
  var anim=set.anim, still=false; try{ still=window.matchMedia('(prefers-reduced-motion: reduce)').matches; }catch(e){}
  if(!dir||anim==='none'||locked||!$('page').offsetWidth||document.visibilityState==='hidden'||pdfOriginal()) return Promise.resolve(change());
  var old=leafOf(), made=[old]; if(dir<0&&anim!=='fade') old.classList.add('under');
  var done=function(){ made.forEach(function(e){ try{ e.getAnimations().forEach(function(a){ a.cancel(); }); }catch(x){} if(e.parentNode) e.parentNode.removeChild(e); }); made=[]; flipEnd=null; var fb=$('flipbox'); if(fb&&!fb.children.length&&fb.parentNode) fb.parentNode.removeChild(fb); };
  flipEnd=done;
  return Promise.resolve(change()).then(function(){ if(flipEnd!==done) return; var dur=still?160:(anim==='curl'?FLIP_MS:300), P='perspective(3800px) ', anims=[], o={duration:dur,easing:FLIP_EASE,fill:'forwards'};
    if(!old.animate){ done(); return; }
    if(anim==='fade'){ anims.push(old.animate([{opacity:1},{opacity:0}],{duration:dur,easing:'ease-out',fill:'forwards'})); }
    else if(anim==='slide'){
      if(dir>0) anims.push(old.animate([{transform:'translateX(0)'},{transform:'translateX(-100%)'}],o));
      else { var nw0=leafOf(); made.push(nw0); anims.push(nw0.animate([{transform:'translateX(-100%)'},{transform:'translateX(0)'}],o)); } }
    else if(dir>0){ var drop=shadeOver(); made.push(drop);
      anims.push(old.animate([{transform:P+'rotateY(0deg)'},{transform:P+'rotateY(-35deg) skewY(-1deg)',offset:.3},{transform:P+'rotateY(-90deg)'}],o));
      anims.push(old.querySelector('.shade').animate([{opacity:0},{opacity:.7,offset:.6},{opacity:1}],o));
      anims.push(old.querySelector('.gloss').animate([{opacity:0},{opacity:1,offset:.35},{opacity:.3}],o));
      anims.push(drop.animate([{opacity:.9},{opacity:.6,offset:.5},{opacity:0}],{duration:dur*1.15,easing:'ease-out',fill:'forwards'})); }
    else { var drop2=shadeOver(); made.push(drop2); var nw=leafOf(); made.push(nw);
      anims.push(nw.animate([{transform:P+'rotateY(-90deg)'},{transform:P+'rotateY(-35deg) skewY(-1deg)',offset:.7},{transform:P+'rotateY(0deg)'}],o));
      anims.push(nw.querySelector('.shade').animate([{opacity:1},{opacity:.5,offset:.5},{opacity:0}],o));
      anims.push(nw.querySelector('.gloss').animate([{opacity:.3},{opacity:1,offset:.65},{opacity:0}],o));
      old.appendChild(drop2); anims.push(drop2.animate([{opacity:0},{opacity:.8,offset:.7},{opacity:.2}],o)); }
    return anims[0].finished.then(function(){ if(flipEnd===done) done(); },function(){}); }); }

/* ---------- speech ---------- */
function voices(){ return synth?synth.getVoices():[]; }
function pickVoice(){ var vs=voices(), bv=cur.book&&cur.book.voice, hit=bv&&vs.find(function(v){ return v.voiceURI===bv.uri; }); if(hit) return hit; return vs.find(function(v){ return v.voiceURI===set.voiceURI; })||vs.find(function(v){ return set.lang&&v.lang.replace('_','-')===set.lang; })||null; }
function utter(text){ var u=NATIVE?{text:text,voice:null,lang:''}:new SpeechSynthesisUtterance(text), v=pickVoice(); if(v){ u.voice=v; u.lang=v.lang.replace('_','-'); }
  u.rate=set.rate; u.pitch=set.pitch; u.volume=set.volume; return u; }
function speak(){ if(!synth){ status('No speech voices here.'); return; }
  var my=++token; clearTimeout(gapTimer); synth.cancel(); live=[];
  if(!cur.sents.length||!cur.sents[cur.idx]||cur.sents[cur.idx].img){ advance(my,0,0); return; }
  mark(true); savePos(); meta();
  var s=cur.sents[cur.idx], parts=chunk(s.text), i=0;
  function next(){ if(my!==token||!playing) return;
    if(i>=parts.length){ var g=set.gap+(s.h&&set.readHeads?700:0); gapTimer=setTimeout(function(){ if(my===token&&playing) advance(my,0,1); },g); return; }
    var u=utter(parts[i++]); live.push(u);
    u.onend=function(){ errs=0; next(); };
    u.onerror=function(e){ if(my!==token) return; if(e.error==='interrupted'||e.error==='canceled') return;
      if(++errs>=3||e.error==='not-allowed'){ pause(); status('The voice could not start. Tap play again, or pick another voice.'); return; } next(); };
    synth.speak(u); }
  setTimeout(next,70); }
function advance(my,skipped,spoke){ if(my!==token||!playing) return;
  if(cur.sents.length&&cur.idx<cur.sents.length-1){ cur.idx++; speak(); return; }
  if(set.sleep===-1&&spoke){ var ch=cur.chapters||[], nextCh=ch.find(function(c){ return c.page===cur.page+1&&!c.para; }); if(nextCh){ pause(); status('Stopped at the end of the chapter.'); return; } }
  if(cur.page>=cur.pages){ pause(); status('End of the book.'); return; }
  if(skipped>=40){ pause(); status('The next 40 pages have no readable text. This looks like a scanned book.'); return; }
  flipTo(1,function(){ return loadPage(cur.page+1,0); }).then(function(){ if(my!==token||!playing) return; if(cur.sents.some(function(s){ return !s.img; })) speak(); else advance(my,skipped+1,0); }); }
function play(){ if(!cur.book) return; var r=visibleRange(); if(cur.idx<r[0]||cur.idx>r[1]) cur.idx=r[0];
  playing=true; document.body.classList.add('tts'); nat('playing',true); errs=0; ui(); armSleep(); keepOn(); status(''); speak(); }
function pause(){ playing=false; nat('playing',false); token++; clearTimeout(gapTimer); if(synth) synth.cancel(); ui(); disarmSleep(); if(!locked) letOff(); }
function restartIfPlaying(){ if(playing) speak(); else meta(); }
function ui(){ $('playIcon').innerHTML=playing?'<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>':'<path d="M7 4v16l13-8z"/>';
  $('play').setAttribute('aria-label',playing?'Pause':'Play'); $('resume').textContent=playing?'Pause':'Listen'; meta(); }
function status(t){ $('status').textContent=t; if(t&&document.body.classList.contains('focus')&&/End|finished|Stopped/.test(t)) toast(t); }
var toastT=null; function toast(t){ var e=$('toast'); e.textContent=t; e.hidden=false; clearTimeout(toastT); toastT=setTimeout(function(){ e.hidden=true; },1600); }
function armSleep(){ disarmSleep(); if(!(set.sleep>0)) return; sleepAt=Date.now()+set.sleep*60000;
  sleepTick=setInterval(function(){ var left=sleepAt-Date.now(); if(left<=0){ pause(); status('Sleep timer finished.'); return; } status('Stopping in '+Math.ceil(left/60000)+' min'); },5000); }
function disarmSleep(){ clearInterval(sleepTick); sleepTick=null; }
function keepOn(){ if(!set.awake) return; if(nat('keepAwake',true)) return; if(!navigator.wakeLock) return; try{ navigator.wakeLock.request('screen').then(function(w){ wake=w; }).catch(function(){}); }catch(e){} }
function letOff(){ nat('keepAwake',false); if(wake){ try{ wake.release(); }catch(e){} wake=null; } }

/* ---------- sleep screen art (photographs redrawn as drawings) ---------- */
var BUILT=FoldArt.list.map(function(x){ return x[0]; }), userArt=[], stockArt=[], artI=0, artCv=0, artTimer=null, artCache={}, artKeys=[];
function loadPic(rec){ return new Promise(function(res){ var im=new Image(); im.onload=function(){ rec.img=im; res(rec); }; im.onerror=function(){ res(rec); }; im.src=rec.src; }); }
[['cat','Cat, from a photograph'],['raccoon','Raccoon, from a photograph']].forEach(function(p){ if(typeof FoldPhotos!=='undefined'&&FoldPhotos[p[0]]){ var r={id:p[0],title:p[1],src:FoldPhotos[p[0]]}; stockArt.push(r); loadPic(r); } });
function picById(name){ var id=name.slice(2); return userArt.concat(stockArt).find(function(x){ return String(x.id)===id; }); }
function artIds(){ var mine=userArt.filter(function(x){ return x.img; }).map(function(x){ return 'p:'+x.id; }), stock=stockArt.filter(function(x){ return x.img; }).map(function(x){ return 'p:'+x.id; });
  if(set.art==='mine') return mine.length?mine:stock;
  if(FoldArt.has(set.art)) return [set.art]; if(set.art.indexOf('p:')===0&&picById(set.art)) return [set.art]; var all=mine.concat(stock,BUILT); return all.length?all:['blank']; }
function artCanvas(n){ return $(n?'artB':'artA'); }
function paintArt(cv,name){ var box=cv.parentNode.getBoundingClientRect(), key=name+'|'+set.artStyle+'|'+Math.round(box.width)+'x'+Math.round(box.height), hit=artCache[key];
  if(hit){ cv.width=hit.width; cv.height=hit.height; cv.getContext('2d').drawImage(hit,0,0); return; }
  var rec=name.indexOf('p:')===0?picById(name):null;
  if(rec&&rec.img) FoldArt.photo(cv,rec.img,set.artStyle); else FoldArt.blank(cv);
  try{ var keep=document.createElement('canvas'); keep.width=cv.width; keep.height=cv.height; keep.getContext('2d').drawImage(cv,0,0); artCache[key]=keep; artKeys.push(key); if(artKeys.length>8) delete artCache[artKeys.shift()]; }catch(e){} }
function artNow(){ var ids=artIds(); return ids[artI%ids.length]; }
function drawArt(){ paintArt(artCanvas(artCv),artNow()); artCanvas(artCv).classList.add('show'); artCanvas(1-artCv).classList.remove('show'); }
function nextArt(){ var ids=artIds(); if(!locked||ids.length<2||document.visibilityState==='hidden') return; artI=(artI+1)%ids.length; LS.set('fr.artN',artI);
  var nx=1-artCv; paintArt(artCanvas(nx),artNow()); artCanvas(nx).classList.add('show'); artCanvas(artCv).classList.remove('show'); artCv=nx; }
function artCycle(on){ clearInterval(artTimer); artTimer=null; if(on&&artIds().length>1) artTimer=setInterval(nextArt,20000); }
function clearArtCache(){ artCache={}; artKeys=[]; }
function picNote(msg){ var n=userArt.length; $('picClear').hidden=!n; $('picNote').textContent=msg||(n?(n+(n===1?' picture':' pictures')+' of yours in the rotation, each redrawn as a realistic black and white drawing.'):'Add photographs from your phone, such as a tiger or an eagle. Each is redrawn as a realistic black and white drawing and joins the rotation.'); }
function addPics(files){ var list=[].slice.call(files||[]).filter(function(f){ return /^image\//.test(f.type)||/\.(jpe?g|png|webp|gif|bmp)$/i.test(f.name); }); if(!list.length){ picNote('None of those were pictures.'); return; }
  var chain=Promise.resolve(); list.forEach(function(f){ chain=chain.then(function(){ return new Promise(function(res){ var fr=new FileReader(); fr.onerror=function(){ res(); };
      fr.onload=function(){ var im=new Image(); im.onerror=function(){ res(); }; im.onload=function(){ try{ var m=Math.min(1,1600/Math.max(im.width,im.height)), c=document.createElement('canvas'); c.width=Math.round(im.width*m); c.height=Math.round(im.height*m);
            c.getContext('2d').drawImage(im,0,0,c.width,c.height); var r={id:'u'+Date.now()+Math.random().toString(36).slice(2,6),src:c.toDataURL('image/jpeg',.85)}; storePut('art',{id:r.id,src:r.src}); loadPic(r).then(function(){ userArt.push(r); res(); }); }catch(e){ res(); } }; im.src=fr.result; };
      fr.readAsDataURL(f); }); }); });
  chain.then(function(){ clearArtCache(); picNote(); if(locked){ drawArt(); artCycle(true); } }); }
function showLock(byButton){ if(locked) return; locked=true; sheet(null); stopAuto();
  artI=(LS.get('fr.artN',-1)+1)%artIds().length; LS.set('fr.artN',artI);
  meta(); $('lock').hidden=false; drawArt(); artCycle(true); keepOn(); volKeysSync();
  if(NATIVE){ nat('immersive',true); nat('overLock',true); } else if(byButton&&!document.fullscreenElement){ lockFs=true; try{ var p=document.documentElement.requestFullscreen&&document.documentElement.requestFullscreen(); if(p&&p.catch) p.catch(function(){}); }catch(e){} } }
function hideLock(){ if(!locked) return; locked=false; artCycle(false); clearArtCache(); $('lock').hidden=true; $('unlock').classList.remove('down'); if(!playing) letOff();
  try{ if(lockFs&&document.fullscreenElement){ var p=document.exitFullscreen(); if(p&&p.catch) p.catch(function(){}); } }catch(e){}
  if(NATIVE){ nat('overLock',false); nat('immersive',focusOn); }
  lockFs=false; volKeysSync(); relayoutSoon(); mark(true); }
var lockFs=false, focusOn=false, fsEntered=false;
function focusMode(on){ focusOn=on; document.body.classList.toggle('focus',on); if(on&&window.innerWidth<720) view('read');
  try{ var de=document.documentElement, p=null; if(NATIVE) nat('immersive',on); else if(on&&!document.fullscreenElement&&de.requestFullscreen) p=de.requestFullscreen({navigationUI:'hide'});
    else if(!on&&document.fullscreenElement&&!locked) p=document.exitFullscreen(); if(p&&p.catch) p.catch(function(){}); }catch(e){}
  setTimeout(function(){ var keep=pg.on?firstOnScreen(pg.screen):cur.idx; layout(); showIdx(keep,false); meta(); },60); }
document.addEventListener('fullscreenchange',function(){ if(document.fullscreenElement){ fsEntered=true; return; } if(fsEntered&&focusOn&&!locked) focusMode(false); fsEntered=false; });
var holdT=null;
$('unlock').addEventListener('pointerdown',function(e){ e.preventDefault(); clearTimeout(holdT); $('unlock').classList.add('down'); holdT=setTimeout(hideLock,800); });
['pointerup','pointerleave','pointercancel'].forEach(function(ev){ $('unlock').addEventListener(ev,function(){ clearTimeout(holdT); $('unlock').classList.remove('down'); }); });
$('unlock').addEventListener('click',function(e){ if(e.detail===0) hideLock(); });
$('lock').addEventListener('contextmenu',function(e){ e.preventDefault(); });
$('lockNow2').addEventListener('click',function(){ showLock(true); });
var rsT=null; window.addEventListener('resize',function(){ clearTimeout(rsT); rsT=setTimeout(function(){ if(locked){ clearArtCache(); drawArt(); } var keep=pg.on?firstOnScreen(pg.screen):cur.idx; layout(); showIdx(keep,false); meta(); },200); });
document.addEventListener('visibilitychange',function(){
  if(document.visibilityState==='hidden'){ flushPuts(); stats.flush(); if(set.autoLock&&playing) showLock(false); return; }
  if(locked){ drawArt(); artCycle(true); keepOn(); } else if(playing) keepOn();
  if(playing&&synth&&!synth.speaking&&!synth.pending) speak(); });

/* ---------- reading time, goals and streaks ---------- */
var act={last:0};
function poke(){ act.last=Date.now(); }
function dayKey(d){ d=d||new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
var stats=(function(){ var S=LS.get('fr.stats',{days:{},books:{}}), dirty=false; if(!S.days) S.days={}; if(!S.books) S.books={};
  function day(){ var k=dayKey(); return S.days[k]||(S.days[k]={ms:0,pages:0}); }
  return { data:S,
    add:function(ms){ var d=day(); d.ms+=ms; if(cur.book&&!cur.book.sample){ S.books[cur.book.id]=(S.books[cur.book.id]||0)+ms; } dirty=true; },
    pages:function(){ day().pages++; dirty=true; },
    flush:function(){ if(dirty){ LS.set('fr.stats',S); dirty=false; } },
    ms:function(k){ return (S.days[k]&&S.days[k].ms)||0; },
    streak:function(){ var n=0, d=new Date(); if(this.ms(dayKey(d))<60000) d.setDate(d.getDate()-1);
      while(this.ms(dayKey(d))>=60000){ n++; d.setDate(d.getDate()-1); } return n; } }; })();
setInterval(function(){ var vis=document.visibilityState==='visible', reading=cur.book&&((playing)||(vis&&!locked&&Date.now()-act.last<120000&&(viewNow==='read'||window.innerWidth>=720)));
  if(reading){ stats.add(15000); stats.flush(); todayCard(); } },15000);
function mins(ms){ return Math.round(ms/60000); }
function hrs(ms){ var m=mins(ms); return m<60?m+' min':(Math.round(m/6)/10)+' h'; }
function todayCard(){ var m=mins(stats.ms(dayKey())), g=set.goalMin, f=Math.min(1,m/g), st=stats.streak();
  $('ringFg').setAttribute('stroke-dashoffset',String(138.2*(1-f)));
  $('todayTxt').textContent=m>=g?('Goal met: '+m+' min today'):(m+' of '+g+' min today');
  $('streakTxt').textContent=st?(st+(st===1?' day':' days')+' in a row. Keep it going.'):'Read a minute today to start a streak.'; }
function insights(){ var S=stats.data, now=new Date(), today=dayKey(now);
  $('stToday').textContent=mins(stats.ms(today))+' min'; $('stStreak').textContent=stats.streak();
  var y=now.getFullYear(), fin=books.filter(function(b){ return !b.sample&&b.finished&&b.finishedAt&&new Date(b.finishedAt).getFullYear()===y; }).length;
  $('stBooks').textContent=fin+' / '+set.goalBooks; $('stBooksL').textContent='books finished in '+y;
  var month=0, year=0; Object.keys(S.days).forEach(function(k){ var ms=S.days[k].ms||0; if(k.slice(0,4)===String(y)){ year+=ms; if(+k.slice(5,7)===now.getMonth()+1) month+=ms; } });
  $('stMonth').textContent=hrs(month); $('stYear').textContent=hrs(year);
  var cpm=LS.get('fr.cpm',0); $('stWpm').textContent=cpm?Math.round(cpm/5.7):'—';
  var wb=$('weekBars'); wb.textContent=''; var max=set.goalMin, days=[], tot=0;
  for(var i=6;i>=0;i--){ var d=new Date(now); d.setDate(now.getDate()-i); var m=mins(stats.ms(dayKey(d))); days.push([d,m]); max=Math.max(max,m); tot+=m; }
  days.forEach(function(x){ var c=document.createElement('div'), bar=document.createElement('i'); bar.style.height=Math.round(x[1]/max*80)+'px'; if(x[1]>=set.goalMin) bar.className='goal';
    var l=document.createElement('span'); l.textContent=x[0].toLocaleDateString([], {weekday:'narrow'}); c.title=x[1]+' min'; c.appendChild(document.createTextNode(x[1]?x[1]:'')); c.appendChild(bar); c.appendChild(l); wb.appendChild(c); });
  $('stWeek').textContent=fmtMin(tot)+' in 7 days';
  var bt=$('bookTimes'); bt.textContent=''; var rows=books.filter(function(b){ return !b.sample&&S.books[b.id]; }).sort(function(a,b){ return S.books[b.id]-S.books[a.id]; }).slice(0,8);
  if(!rows.length){ var li0=document.createElement('li'); li0.innerHTML='<span class="hint" style="padding:8px 0">Time spent with each book shows up here.</span>'; bt.appendChild(li0); }
  rows.forEach(function(b){ var li=document.createElement('li'), go=document.createElement('button'); go.className='go'; var sp=document.createElement('span'); sp.textContent=b.name; var sm=document.createElement('small'); sm.textContent=hrs(S.books[b.id]);
    go.appendChild(sp); go.appendChild(sm); go.addEventListener('click',function(){ openBook(b).then(function(){ view('read'); }); }); li.appendChild(go); li.appendChild(document.createElement('span')); bt.appendChild(li); });
  $('goalMin').value=String(set.goalMin); $('goalBooks').value=set.goalBooks; todayCard(); vocabList(); }
$('goalMin').addEventListener('change',function(){ set.goalMin=parseInt($('goalMin').value,10)||20; saveSet(); insights(); });
$('goalBooks').addEventListener('change',function(){ set.goalBooks=Math.max(1,parseInt($('goalBooks').value,10)||12); saveSet(); insights(); });
$('todayCard').addEventListener('click',function(){ view('stats'); });

/* ---------- library ---------- */
var KIND={pdf:'PDF',epub:'EPUB',txt:'TEXT',sample:'GUIDE',mobi:'KINDLE',fb2:'FB2',docx:'WORD',rtf:'RTF',html:'HTML',md:'MD',cbz:'COMIC',zip:'ZIP'};
var collections=LS.get('fr.collections',[]);
function saveCols(){ LS.set('fr.collections',collections); }
function coverEl(b){ var c=document.createElement('div'); c.className='cover';
  var t=document.createElement('b'); t.textContent=b.name; var k=document.createElement('i'); k.textContent=KIND[b.kind||'pdf']||'BOOK'; c.appendChild(t); c.appendChild(k);
  if(b.cover){ var im=document.createElement('img'); im.alt=''; im.loading='lazy'; im.onerror=function(){ im.remove(); }; im.src=b.cover; c.appendChild(im); }
  if(b.finished){ var d=document.createElement('span'); d.className='done'; d.textContent='READ'; c.appendChild(d); }
  return c; }
function prog(b){ if(b.finished) return 100; if(b.prog!=null) return Math.round(b.prog); var pg2=(b.pos&&b.pos.page)||1; return b.pages?Math.round((pg2-1)/b.pages*100):0; }
function statusOf(b){ if(b.finished) return 'done'; return (b.prog>0||(b.pos&&(b.pos.page>1||b.pos.sent>0)))?'reading':'new'; }
function libFilters(){ var box=$('libFilter'); box.textContent=''; var own=books.filter(function(b){ return !b.sample; });
  var items=[['all','All',own.length],['reading','Reading',own.filter(function(b){ return statusOf(b)==='reading'; }).length],['new','Not started',own.filter(function(b){ return statusOf(b)==='new'; }).length],['done','Finished',own.filter(function(b){ return b.finished; }).length]];
  collections.forEach(function(c){ items.push(['c:'+c,c,own.filter(function(b){ return (b.cols||[]).indexOf(c)>=0; }).length]); });
  if(!items.some(function(x){ return x[0]===set.libFilter; })) set.libFilter='all';
  items.forEach(function(x){ var b=document.createElement('button'); b.className='chip'+(set.libFilter===x[0]?' on':''); b.textContent=x[1]; var s=document.createElement('small'); s.textContent=x[2]; b.appendChild(s);
    b.addEventListener('click',function(){ set.libFilter=x[0]; saveSet(); shelf(); }); box.appendChild(b); });
  box.hidden=own.length===0; }
function shelf(){ var ul=$('books'); ul.textContent=''; var own=books.filter(function(b){ return !b.sample; });
  $('access').hidden=own.length>0; $('addMore').hidden=own.length===0; $('libTools').hidden=own.length===0;
  libFilters();
  if(cur.book){ var cb=cur.book, cc=$('contCover'); cc.textContent=''; cc.appendChild(coverEl(cb)); $('contTitle').textContent=cb.name;
    var p=Math.round(frac()*100); $('contSub').textContent=(cb.author?cb.author+' · ':'')+'p. '+vpage(cur.page,cur.idx)+' of '+vtotal()+' · '+p+'%'; $('contBar').style.width=p+'%'; }
  var q=($('libQ').value||'').trim().toLowerCase(), f=set.libFilter;
  var list=own.filter(function(b){ if(q&&(b.name+' '+(b.author||'')).toLowerCase().indexOf(q)<0) return false;
    if(f==='reading') return statusOf(b)==='reading'; if(f==='new') return statusOf(b)==='new'; if(f==='done') return !!b.finished; if(f.indexOf('c:')===0) return (b.cols||[]).indexOf(f.slice(2))>=0; return true; });
  var srt=set.libSort, key=function(b){ return (b.author||'~').split(/[,&]/)[0].trim().split(' ').pop().toLowerCase(); };
  list.sort(function(a,b){ if(srt==='title') return a.name.localeCompare(b.name,undefined,{numeric:true}); if(srt==='author') return key(a).localeCompare(key(b))||a.name.localeCompare(b.name);
    if(srt==='progress') return prog(b)-prog(a); if(srt==='added') return (b.added||0)-(a.added||0); return (b.opened||b.added||0)-(a.opened||a.added||0); });
  if(!q&&f==='all') list.push(SAMPLE);
  ul.classList.toggle('list',set.libView==='list');
  var lastG=null;
  list.forEach(function(b){ if(srt==='author'&&!b.sample){ var g=b.author?b.author.split(/[,&]/)[0].trim():'Unknown author'; if(g!==lastG){ var gh=document.createElement('li'); gh.className='ghead'; gh.textContent=g; ul.appendChild(gh); lastG=g; } }
    var li=document.createElement('li'); li.className='tile'+(cur.book&&cur.book.id===b.id?' on':'');
    var open=document.createElement('button'); open.className='open'; open.setAttribute('aria-label','Open '+b.name);
    var t=document.createElement('span'); t.className='t'; t.textContent=b.name; var a=document.createElement('span'); a.className='a'; a.textContent=b.author||''; var sm=document.createElement('small');
    var pr=prog(b); sm.textContent=b.sample?'Guide':(b.finished?'Finished':(statusOf(b)==='new'?'New · '+(KIND[b.kind]||''):pr+'%'+((stats.data.books[b.id]||0)>=60000?' · '+hrs(stats.data.books[b.id]):'')));
    open.appendChild(coverEl(b)); open.appendChild(t); if(b.author) open.appendChild(a); open.appendChild(sm);
    var lp=null, lpDone=false;
    open.addEventListener('pointerdown',function(){ lpDone=false; clearTimeout(lp); if(!b.sample) lp=setTimeout(function(){ lpDone=true; bookInfo(b); },550); });
    ['pointerup','pointerleave','pointercancel','pointermove'].forEach(function(ev){ open.addEventListener(ev,function(e){ if(ev==='pointermove'&&Math.abs(e.movementY||0)<3) return; clearTimeout(lp); }); });
    open.addEventListener('contextmenu',function(e){ e.preventDefault(); });
    open.addEventListener('click',function(){ if(lpDone){ lpDone=false; return; } if(cur.book===b){ view('read'); return; } openBook(b).then(function(){ view('read'); }); });
    li.appendChild(open);
    if(set.libView==='list'&&!b.sample){ var dt=document.createElement('button'); dt.className='dots'; dt.textContent='⋯'; dt.setAttribute('aria-label','Details for '+b.name); dt.addEventListener('click',function(){ bookInfo(b); }); li.appendChild(dt); }
    ul.appendChild(li); });
  $('shelfNote').textContent=own.length?(own.length+(own.length===1?' book':' books')+' on this device'+(list.length<own.length?', '+list.filter(function(b){ return !b.sample; }).length+' shown':'')+'. Press and hold a cover for details.'):''; }
$('libQ').addEventListener('input',shelf);
$('libSort').addEventListener('change',function(){ set.libSort=$('libSort').value; saveSet(); shelf(); });
$('libView').addEventListener('click',function(){ set.libView=set.libView==='list'?'grid':'list'; saveSet(); libViewIcon(); shelf(); });
function libViewIcon(){ $('libView').innerHTML=set.libView==='list'?'<svg viewBox="0 0 24 24"><rect x="4" y="4" width="6.5" height="6.5"/><rect x="13.5" y="4" width="6.5" height="6.5"/><rect x="4" y="13.5" width="6.5" height="6.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5"/></svg>':'<svg viewBox="0 0 24 24"><path d="M5 6.5h14M5 12h14M5 17.5h14"/></svg>';
  $('libView').setAttribute('aria-label',set.libView==='list'?'Show as covers':'Show as list'); }
$('resume').addEventListener('click',function(){ if(playing){ pause(); return; } view('read'); play(); });
$('contRead').addEventListener('click',function(){ view('read'); });

/* adding books */
var pendingMeta=LS.get('fr.pendingMeta',[]);
function metaKey(b){ return (b.file||b.name||'').toLowerCase()+'|'+(b.size||0); }
function applyPending(b){ var k=metaKey(b), i=pendingMeta.findIndex(function(m){ return m.key===k||(m.file&&m.file===b.file); }); if(i<0) return;
  var m=pendingMeta[i]; ['name','author','pos','marks','annos','cols','finished','finishedAt','prog','titled'].forEach(function(f){ if(m[f]!=null) b[f]=m[f]; });
  if(m.ms) stats.data.books[b.id]=m.ms; pendingMeta.splice(i,1); LS.set('fr.pendingMeta',pendingMeta); }
function addFiles(files){ var all=[].slice.call(files||[]), first=null, skipped=0, dup=null, chain=Promise.resolve();
  all.forEach(function(f){ chain=chain.then(function(){ var kind=Formats.kindOf(f.name,f.type);
    return (kind?Promise.resolve(kind):Formats.sniff(f)).then(function(k){ if(k==='zip') k='cbz'; if(!k){ skipped++; return; }
      var base=f.name.replace(/\.(fb2\.zip|[a-z0-9]{2,5})$/i,'');
      var ex=books.find(function(b){ return !b.sample&&b.file===f.name&&b.size===f.size; }); if(ex){ dup=dup||ex; return; }
      var b={id:'b'+Date.now()+Math.random().toString(36).slice(2,7),name:base,file:f.name,size:f.size,kind:k,blob:f,pages:0,pos:{page:1,sent:0},marks:[],annos:[],cols:[],added:Date.now()};
      if(set.libFilter.indexOf('c:')===0) b.cols=[set.libFilter.slice(2)];
      applyPending(b); books.push(b); dbPut(b,true); if(!first) first=b; }); }); });
  return chain.then(function(){ shelf(); var target=first||dup;
    if(!target){ $('shelfNote').textContent=skipped?'Those files are not a kind of book this reader opens.':''; return; }
    return openBook(target).then(function(){ shelf(); if(skipped) toast(skipped+' skipped: not a book format'); else if(!first&&dup) toast('Already in your library'); view('read'); }); }); }
$('filePick').addEventListener('change',function(e){ var fs=e.target.files; addFiles(fs); e.target.value=''; });
/* "Open with Fold Reader" from a file manager or another app */
function openIncoming(){ if(!NATIVE||typeof window.AndroidTTS.pendingOpen!=='function') return; var name=''; try{ name=window.AndroidTTS.pendingOpen(); }catch(e){} if(!name) return;
  status('Opening '+name+'…');
  fetch('/__open?t='+Date.now()).then(function(r){ return r.blob(); }).then(function(bl){ try{ window.AndroidTTS.clearOpen(); }catch(e){}
    if(!bl.size){ status('That file could not be read.'); return; }
    var f; try{ f=new File([bl],name,{type:bl.type||''}); }catch(e){ f=bl; f.name=name; } return addFiles([f]); }).catch(function(){ status('That file could not be read.'); }); }
window.__opened=openIncoming;

/* book details */
var infoBook=null;
function bookInfo(b){ infoBook=b; var c=$('infoCover'); c.textContent=''; c.appendChild(coverEl(b));
  $('infoTitle').value=b.name; $('infoAuthor').value=b.author||'';
  var facts=[(KIND[b.kind]||'Book'),b.size?(b.size>1048576?(b.size/1048576).toFixed(1)+' MB':Math.max(1,Math.round(b.size/1024))+' KB'):'',b.added?'added '+new Date(b.added).toLocaleDateString():'',
    stats.data.books[b.id]?hrs(stats.data.books[b.id])+' read':'',prog(b)+'%'].filter(Boolean);
  $('infoFacts').textContent=facts.join(' · '); $('infoBar').style.width=prog(b)+'%';
  $('infoDone').textContent=b.finished?'Mark as not finished':'Mark as finished'; $('infoRm').textContent='Remove from library'; $('infoRm').dataset.sure='';
  infoCols(); sheet('infoSheet'); }
function infoCols(){ var box=$('infoCols'); box.textContent=''; var b=infoBook; if(!b.cols) b.cols=[];
  if(!collections.length){ var h=document.createElement('p'); h.className='hint'; h.textContent='No collections yet. Make one below.'; box.appendChild(h); }
  collections.forEach(function(cn){ var ch=document.createElement('button'); ch.className='chip'+(b.cols.indexOf(cn)>=0?' on':''); ch.textContent=cn;
    ch.addEventListener('click',function(){ var i=b.cols.indexOf(cn); if(i>=0) b.cols.splice(i,1); else b.cols.push(cn); dbPut(b,true); infoCols(); shelf(); });
    var x=document.createElement('button'); x.className='chip'; x.textContent='×'; x.setAttribute('aria-label','Delete collection '+cn);
    x.addEventListener('click',function(){ if(x.dataset.sure!=='1'){ x.dataset.sure='1'; x.textContent='Delete?'; return; } collections=collections.filter(function(c){ return c!==cn; }); saveCols();
      books.forEach(function(bb){ if(bb.cols&&bb.cols.indexOf(cn)>=0){ bb.cols=bb.cols.filter(function(c){ return c!==cn; }); dbPut(bb); } }); if(set.libFilter==='c:'+cn) set.libFilter='all'; infoCols(); shelf(); });
    box.appendChild(ch); box.appendChild(x); }); }
$('newColBtn').addEventListener('click',function(){ var n=$('newCol').value.trim(); if(!n) return; if(collections.indexOf(n)<0){ collections.push(n); saveCols(); } if(infoBook.cols.indexOf(n)<0) infoBook.cols.push(n); dbPut(infoBook,true); $('newCol').value=''; infoCols(); shelf(); });
$('infoTitle').addEventListener('change',function(){ var v=$('infoTitle').value.trim(); if(v){ infoBook.name=v; infoBook.titled=true; dbPut(infoBook,true); shelf(); if(cur.book===infoBook) meta(); } });
$('infoAuthor').addEventListener('change',function(){ infoBook.author=$('infoAuthor').value.trim(); dbPut(infoBook,true); shelf(); });
$('infoOpen').addEventListener('click',function(){ var b=infoBook; sheet(null); if(cur.book===b){ view('read'); return; } openBook(b).then(function(){ view('read'); }); });
$('infoDone').addEventListener('click',function(){ var b=infoBook; b.finished=!b.finished; b.finishedAt=b.finished?Date.now():null; if(b.finished) b.prog=100; dbPut(b,true); bookInfo(b); shelf(); });
$('infoReset').addEventListener('click',function(){ var b=infoBook; b.pos={page:1,sent:0}; b.prog=0; b.finished=false; dbPut(b,true); if(cur.book===b) turn(1,0); sheet(null); shelf(); toast('Back to the beginning'); });
$('infoRm').addEventListener('click',function(){ var b=infoBook, x=$('infoRm'); if(x.dataset.sure!=='1'){ x.dataset.sure='1'; x.textContent='Tap again to remove'; return; }
  dbDel(b.id); delete textCache[b.id]; var P=LS.get('fr.pos',{}); delete P[b.id]; LS.set('fr.pos',P); books=books.filter(function(y){ return y.id!==b.id; }); sheet(null); if(cur.book&&cur.book.id===b.id) openBook(SAMPLE).then(shelf); else shelf(); });

/* ---------- sheets ---------- */
var SHEETS=['voiceSheet','aaSheet','tocSheet','noteSheet','findSheet','moreSheet','xraySheet','infoSheet'];
function sheet(id){ SHEETS.forEach(function(s){ $(s).hidden=s!==id; }); $('scrim').hidden=!id; if(!id) clearFound(); }
$('scrim').addEventListener('click',function(){ sheet(null); });
[].forEach.call(document.querySelectorAll('[data-close]'),function(b){ b.addEventListener('click',function(){ sheet(null); }); });
function segTabs(segId,paneSel,cb){ $(segId).addEventListener('click',function(e){ var b=e.target.closest('button'); if(!b) return; [].forEach.call($(segId).children,function(x){ x.classList.toggle('on',x===b); });
  [].forEach.call(document.querySelectorAll(paneSel),function(p){ p.hidden=p.dataset.pane!==b.dataset.v; }); if(cb) cb(b.dataset.v); }); }
function segShow(segId,paneSel,v){ [].forEach.call($(segId).children,function(x){ x.classList.toggle('on',x.dataset.v===v); }); [].forEach.call(document.querySelectorAll(paneSel),function(p){ p.hidden=p.dataset.pane!==v; }); }
segTabs('aaSeg','#aaSheet .aapane'); segTabs('tocSeg','#tocSheet .tocpane');
$('aaBtn').addEventListener('click',function(){ if(!$('aaSheet').hidden){ sheet(null); return; } $('pdfRow').hidden=!cur.doc; sheet('aaSheet'); });
$('tocBtn').addEventListener('click',function(){ if(!$('tocSheet').hidden){ sheet(null); return; } toc(); sheet('tocSheet'); });
$('moreBtn').addEventListener('click',function(){ if(!$('moreSheet').hidden){ sheet(null); return; } $('miAutoT').innerHTML=(auto.on?'Stop auto scroll':'Auto scroll')+'<br><small>'+(pg.on?'Turns the page every few seconds':'Scrolls the page slowly')+'</small>'; sheet('moreSheet'); });

/* contents, bookmarks, notes */
var anF='all';
function li2(text,small,go,x,cls){ var li=document.createElement('li'), b=document.createElement('button'); b.className='go'+(cls?' '+cls:''); var sp=document.createElement('span');
  if(typeof text==='string') sp.textContent=text; else sp.appendChild(text); var sm=document.createElement('small'); sm.textContent=small||''; b.appendChild(sp); b.appendChild(sm); b.addEventListener('click',go); li.appendChild(b);
  if(x){ var xb=document.createElement('button'); xb.className='x'; xb.textContent='×'; xb.setAttribute('aria-label','Remove'); xb.addEventListener('click',x); li.appendChild(xb); } else li.appendChild(document.createElement('span')); return li; }
function toc(){ $('tocTitle').textContent=cur.book?cur.book.name:'Contents'; $('goNum').max=vtotal(); $('goNum').value=vpage(cur.page,cur.idx);
  var cl=$('chapList'); cl.textContent=''; var ch=cur.chapters||[], here=chapterAt(cur.page,curPara()); $('chapNone').hidden=ch.length>0;
  ch.forEach(function(c,i){ var l=li2(c.title,'p. '+(cur.sections?Math.floor((cur.cum[c.page-1]||0)/VCH)+1:c.page),function(){ jumpPara(c.page,c.para||0); },null,i===here?'cur':''); if(c.level) l.className='lv'+c.level; cl.appendChild(l); });
  setTimeout(function(){ var c=cl.querySelector('.cur'); if(c) try{ c.scrollIntoView({block:'center'}); }catch(e){} },30);
  var bl=$('bmList'); bl.textContent=''; var marks=(cur.book&&cur.book.marks||[]).slice().sort(function(a,b){ return a.page-b.page||a.sent-b.sent; }); $('bmNone').hidden=marks.length>0;
  marks.forEach(function(m){ bl.appendChild(li2(m.text||'Bookmark','p. '+(m.vp||m.page),function(){ jump(m.page,m.sent); },function(){ cur.book.marks=cur.book.marks.filter(function(q){ return q!==m; }); if(!cur.book.sample) dbPut(cur.book,true); toc(); meta(); })); });
  var fb=$('anFilter'); fb.textContent=''; [['all','All'],['yellow',''],['green',''],['blue',''],['pink',''],['under','Underlined'],['note','With notes']].forEach(function(f){
    var b=document.createElement('button'); b.className='chip'+(anF===f[0]?' on':''); if(f[1]) b.textContent=f[1]; else { var s=document.createElement('span'); s.className='sw'; s.style.background='var(--h'+f[0].charAt(0)+')'; b.appendChild(s); b.appendChild(document.createTextNode(HLC[f[0]])); }
    b.addEventListener('click',function(){ anF=f[0]; toc(); }); fb.appendChild(b); });
  var al=$('anList'); al.textContent=''; var an=annos().slice().sort(function(a,b){ return a.page-b.page||a.idx-b.idx; });
  var shown=an.filter(function(a){ return anF==='all'||(anF==='note'?!!a.note:a.hl===anF); }); $('anNone').hidden=shown.length>0; $('anCopy').hidden=$('anSave').hidden=!an.length;
  shown.forEach(function(a){ var frag=document.createElement('span'); if(a.hl){ var sw=document.createElement('span'); sw.className='sw'; sw.style.background=a.hl==='under'?'none':'var(--h'+a.hl.charAt(0)+')'; if(a.hl==='under') sw.style.borderBottom='2px solid var(--ink)'; frag.appendChild(sw); }
    var q=document.createElement('q'); q.textContent=a.text; frag.appendChild(q); if(a.note){ var em=document.createElement('em'); em.textContent='✎ '+a.note; frag.appendChild(em); }
    var l=li2(frag,'p. '+(a.vp||a.page),function(){ jump(a.page,a.idx); },function(){ cur.book.annos=annos().filter(function(q2){ return q2!==a; }); saveAnnos(); toc(); }); l.firstChild.classList.add('wrap'); al.appendChild(l); }); }
$('goBtn').addEventListener('click',function(){ var n=parseInt($('goNum').value,10); if(n>=1){ var l=locateV(Math.min(vtotal(),n)); jump(l.page,{f:l.f}); } });
$('bm').addEventListener('click',function(){ if(!cur.book) return; var b=cur.book; if(!b.marks) b.marks=[]; var vr=visibleRange();
  var on=b.marks.filter(function(m){ return m.page===cur.page&&m.sent>=vr[0]&&m.sent<=vr[1]; });
  if(on.length) b.marks=b.marks.filter(function(m){ return on.indexOf(m)<0; });
  else { var i=vr[0], s=cur.sents[i]&&cur.sents[i].text||''; b.marks.push({page:cur.page,sent:i,vp:vpage(cur.page,i),text:s.length>70?s.slice(0,68)+'…':s,t:Date.now()}); }
  if(!b.sample) dbPut(b,true); meta(); toast(on.length?'Bookmark removed':'Bookmarked p. '+vpage(cur.page,vr[0])); });
function notesText(md){ var b=cur.book, an=annos().slice().sort(function(a,b2){ return a.page-b2.page||a.idx-b2.idx; }), out=[];
  out.push(md?'# '+b.name:b.name); if(b.author) out.push(md?'*'+b.author+'*':b.author); out.push('');
  var lastCh=null; an.forEach(function(a){ var ci=chapterAt(a.page,0), cn=ci>=0?cur.chapters[ci].title:''; if(md&&cn&&cn!==lastCh){ out.push('## '+cn); out.push(''); lastCh=cn; }
    out.push((md?'> ':'"')+a.text+(md?'':'"')); out.push((md?'*':'')+'p. '+(a.vp||a.page)+(a.hl?' · '+HLC[a.hl]:'')+(md?'*':'')); if(a.note) out.push((md?'**Note:** ':'Note: ')+a.note); out.push(''); });
  return out.join('\n'); }
$('anCopy').addEventListener('click',function(){ copyText(notesText(false),'Notes copied.'); });
$('anSave').addEventListener('click',function(){ saveFile((cur.book.name||'notes').replace(/[^\w\- ]+/g,'').slice(0,60)+' - notes.md',notesText(true),'text/markdown'); });
function saveFile(name,text,type){ try{ var a=document.createElement('a'), u=URL.createObjectURL(new Blob([text],{type:type||'text/plain'})); a.href=u; a.download=name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){ URL.revokeObjectURL(u); },4000); }catch(e){}
  if(NATIVE) copyText(text,'Copied to the clipboard. Paste it into any notes app.'); }

/* highlights and notes are kept per sentence, with the book */
var noteIdx=-1, noteEnd=-1, lkWord='';
function annos(){ return cur.book?(cur.book.annos||(cur.book.annos=[])):[]; }
function annoAt(page,idx){ var s=(page===cur.page&&cur.sents[idx])?cur.sents[idx].text.slice(0,40):null; return annos().find(function(a){ return a.page===page&&a.idx<=idx&&(a.end||a.idx)>=idx&&(s===null||a.idx!==idx||a.key===s); }); }
function paintAnnos(){ [].forEach.call($('text').querySelectorAll('.s'),function(sp){ var i=+sp.dataset.i, a=annoAt(cur.page,i);
  ['yellow','green','blue','pink','under'].forEach(function(c){ sp.classList.toggle('hl-'+c,!!(a&&a.hl===c)); }); sp.classList.toggle('noted',!!(a&&a.note&&(a.end||a.idx)===i)); }); }
function saveAnnos(){ if(cur.book&&!cur.book.sample) dbPut(cur.book,true); paintAnnos(); }
function upsert(fn){ if(!cur.book||!cur.sents[noteIdx]) return; var a=annoAt(cur.page,noteIdx);
  if(!a){ var t=cur.sents.slice(noteIdx,noteEnd+1).map(function(s){ return s.text; }).join(' '); a={page:cur.page,idx:noteIdx,end:noteEnd,vp:vpage(cur.page,noteIdx),key:cur.sents[noteIdx].text.slice(0,40),text:t.length>400?t.slice(0,398)+'…':t,hl:'',note:'',t:Date.now()}; annos().push(a); }
  fn(a); if(!a.hl&&!a.note) cur.book.annos=annos().filter(function(x){ return x!==a; }); saveAnnos(); }
function openNote(idx,word){ if(!cur.sents[idx]||cur.sents[idx].img) return; noteIdx=idx; var a=annoAt(cur.page,idx); if(a){ noteIdx=a.idx; noteEnd=a.end||a.idx; } else noteEnd=idx;
  lkWord=(word||'').trim(); $('wordBox').hidden=!lkWord; $('lkWord').textContent=lkWord; $('lkOut').hidden=true; $('lkOut').textContent=''; [].forEach.call($('lkTabs').children,function(c){ c.classList.remove('on'); });
  $('noteHead').textContent=lkWord?'Look up':'Highlight or note'; noteQuote();
  [].forEach.call($('hlRow').children,function(c){ c.classList.toggle('on',!!(a&&a.hl===c.dataset.c&&c.dataset.c)); });
  $('noteText').value=a&&a.note?a.note:''; $('noteDel').hidden=!(a&&a.note); sheet('noteSheet'); }
function noteQuote(){ $('noteQuote').textContent=cur.sents.slice(noteIdx,noteEnd+1).map(function(s){ return s.text; }).join(' '); $('extendSent').hidden=noteEnd>=cur.sents.length-1; }
$('extendSent').addEventListener('click',function(){ var a=annoAt(cur.page,noteIdx); if(noteEnd<cur.sents.length-1){ noteEnd++; if(a){ a.end=noteEnd; var t=cur.sents.slice(a.idx,noteEnd+1).map(function(s){ return s.text; }).join(' '); a.text=t.length>400?t.slice(0,398)+'…':t; saveAnnos(); } noteQuote(); } });
$('hlRow').addEventListener('click',function(e){ var c=e.target.closest('.hlc'); if(!c) return; var col=c.dataset.c; upsert(function(a){ a.hl=a.hl===col?'':col; }); var a=annoAt(cur.page,noteIdx);
  [].forEach.call($('hlRow').children,function(x){ x.classList.toggle('on',!!(a&&a.hl&&a.hl===x.dataset.c)); }); if(col) LS.set('fr.lastHl',col); });
$('noteSave').addEventListener('click',function(){ var v=$('noteText').value.trim(); upsert(function(a){ a.note=v; if(v&&!a.hl) a.hl=''; }); sheet(null); toast(v?'Note saved':'Note removed'); });
$('noteDel').addEventListener('click',function(){ upsert(function(a){ a.note=''; }); sheet(null); toast('Note removed'); });
$('readHere').addEventListener('click',function(){ cur.idx=noteIdx; sheet(null); if(playing) speak(); else play(); });
function copyText(t,okMsg){ try{ navigator.clipboard.writeText(t).then(function(){ toast(okMsg); },function(){ fallbackCopy(t,okMsg); }); }catch(e){ fallbackCopy(t,okMsg); } }
function fallbackCopy(t,okMsg){ try{ var ta=document.createElement('textarea'); ta.value=t; ta.style.position='fixed'; ta.style.opacity='0'; document.body.appendChild(ta); ta.select(); var ok=document.execCommand('copy'); ta.remove(); toast(ok?okMsg:'Copying is not allowed here.'); }catch(e){ toast('Copying is not allowed here.'); } }
$('copySent').addEventListener('click',function(){ copyText($('noteQuote').textContent,'Copied'); });
$('miMark').addEventListener('click',function(){ var r=visibleRange(); if(cur.sents.length) openNote(r[0]); else toast('There is no text on this page to mark.'); });

/* ---------- dictionary, Wikipedia, translation ---------- */
function bookLang(){ var l=(cur.book&&cur.book.lang)||set.lang||navigator.language||'en'; return l.slice(0,2).toLowerCase(); }
function trTarget(){ var t=set.trTo||(navigator.language||'en').slice(0,2); if(t===bookLang()) t=bookLang()==='en'?'es':'en'; return t; }
function strip(h){ var d=document.createElement('div'); d.innerHTML=h; return (d.textContent||'').trim(); }
function lkShow(nodes){ var o=$('lkOut'); o.textContent=''; o.hidden=false; nodes.forEach(function(n){ o.appendChild(typeof n==='string'?document.createTextNode(n):n); }); }
function el(tag,text,cls){ var e=document.createElement(tag); if(text!=null) e.textContent=text; if(cls) e.className=cls; return e; }
function offline(){ lkShow([el('p','You seem to be offline. Lookups need an internet connection; everything else works without one.')]); }
function getJSON(u){ return fetch(u,{headers:{'Accept':'application/json'}}).then(function(r){ if(!r.ok) throw new Error(r.status); return r.json(); }); }
function define(word,cb){ var w=word.replace(/[^\p{L}\p{N}'’-]/gu,''), lang=bookLang();
  function wikt(x){ return getJSON('https://en.wiktionary.org/api/rest_v1/page/definition/'+encodeURIComponent(x)+'?redirect=true'); }
  return wikt(w).catch(function(){ return wikt(w.toLowerCase()); }).then(function(j){ var keys=Object.keys(j); keys.sort(function(a,b){ return (b===lang)-(a===lang)||(b==='en')-(a==='en'); });
      var out=[]; keys.slice(0,2).forEach(function(k){ (j[k]||[]).slice(0,3).forEach(function(e){ var defs=(e.definitions||[]).map(function(d){ return strip(d.definition||''); }).filter(Boolean).slice(0,3);
        if(defs.length) out.push({pos:e.partOfSpeech+(keys.length>1&&e.language?' · '+e.language:''),defs:defs}); }); });
      if(!out.length) throw new Error('none'); return out; })
    .catch(function(){ return getJSON('https://api.dictionaryapi.dev/api/v2/entries/en/'+encodeURIComponent(w.toLowerCase())).then(function(j){ var out=[];
      (j[0]&&j[0].meanings||[]).slice(0,3).forEach(function(m){ out.push({pos:m.partOfSpeech,defs:(m.definitions||[]).slice(0,3).map(function(d){ return d.definition; })}); }); if(!out.length) throw new Error('none'); return out; }); })
    .then(function(out){ if(cb) cb(out); return out; }); }
function defNodes(out){ var n=[]; out.forEach(function(e){ n.push(el('p',e.pos,'pos')); var ol=el('ol'); e.defs.forEach(function(d){ ol.appendChild(el('li',d)); }); n.push(ol); }); return n; }
function defText(out){ return out.map(function(e){ return e.pos+': '+e.defs.join('; '); }).join('\n'); }
$('lkTabs').addEventListener('click',function(e){ var c=e.target.closest('.chip'); if(!c) return; [].forEach.call($('lkTabs').children,function(x){ x.classList.toggle('on',x===c); });
  var w=lkWord, v=c.dataset.v; if(!w) return;
  if(v==='web'){ ext('https://www.google.com/search?q='+encodeURIComponent('define '+w)); return; }
  if(!navigator.onLine){ offline(); return; }
  lkShow([el('p','Looking up…')]);
  if(v==='dict'){ define(w).then(function(out){ lkShow(defNodes(out)); vocabAdd(w,$('noteQuote').textContent,defText(out)); toast('Saved to vocabulary'); })
      .catch(function(){ lkShow([el('p','No dictionary entry found for “'+w+'”.')]); vocabAdd(w,$('noteQuote').textContent,''); }); }
  if(v==='wiki'){ var lang=bookLang(); getJSON('https://'+lang+'.wikipedia.org/api/rest_v1/page/summary/'+encodeURIComponent(w.replace(/ /g,'_')))
      .catch(function(){ return getJSON('https://en.wikipedia.org/api/rest_v1/page/summary/'+encodeURIComponent(w.replace(/ /g,'_'))); })
      .then(function(j){ var n=[]; if(j.thumbnail&&j.thumbnail.source){ var im=el('img'); im.src=j.thumbnail.source; im.alt=''; n.push(im); } n.push(el('p',j.extract||'No summary.'));
        var a=el('a','Read the full article ›'); a.href='#'; a.addEventListener('click',function(ev){ ev.preventDefault(); ext(j.content_urls&&j.content_urls.mobile?j.content_urls.mobile.page:'https://wikipedia.org/wiki/'+encodeURIComponent(w)); }); n.push(a); lkShow(n); })
      .catch(function(){ lkShow([el('p','Wikipedia has no article called “'+w+'”.')]); }); }
  if(v==='tr') translate(w); });
var TRL=[['en','English'],['af','Afrikaans'],['zu','Zulu'],['xh','Xhosa'],['st','Sesotho'],['es','Spanish'],['fr','French'],['de','German'],['pt','Portuguese'],['it','Italian'],['nl','Dutch'],['ru','Russian'],['zh','Chinese'],['ja','Japanese'],['ko','Korean'],['ar','Arabic'],['hi','Hindi'],['sw','Swahili'],['pl','Polish'],['tr','Turkish']];
function translate(text){ var from=bookLang(), to=trTarget(), sel=el('select'); sel.style.minHeight='36px';
  TRL.forEach(function(x){ var o=el('option',x[1]); o.value=x[0]; sel.appendChild(o); }); sel.value=to;
  sel.addEventListener('change',function(){ set.trTo=sel.value; saveSet(); translate(text); });
  var lab=el('label','Into '); lab.style.cssText='display:flex;gap:8px;align-items:center;font-weight:700'; lab.appendChild(sel);
  lkShow([lab,el('p','Translating…')]);
  getJSON('https://api.mymemory.translated.net/get?q='+encodeURIComponent(text.slice(0,480))+'&langpair='+from+'|'+to).then(function(j){ var t=j&&j.responseData&&j.responseData.translatedText;
    if(!t||/INVALID|QUERY LENGTH/i.test(t)) throw new Error('x'); lkShow([lab,el('p',strip(t),'res')]); })
  .catch(function(){ lkShow([lab,el('p','The translation service did not answer. Try again in a moment.')]); }); }
$('trSent').addEventListener('click',function(){ if(!navigator.onLine){ $('wordBox').hidden=false; offline(); return; } $('wordBox').hidden=false; if(!lkWord) $('lkWord').textContent=''; translate($('noteQuote').textContent); });

/* vocabulary builder and flashcards */
var vocab=LS.get('fr.vocab',[]), vocabMode='learning';
function vocabAdd(w,ctx,def){ var lw=w.toLowerCase(), b=cur.book; var ex=vocab.find(function(v){ return v.w.toLowerCase()===lw&&v.book===(b?b.name:''); });
  if(ex){ if(def&&!ex.def) ex.def=def; ex.n=(ex.n||1)+1; } else vocab.unshift({w:w,ctx:ctx.slice(0,300),book:b?b.name:'',def:def||'',t:Date.now(),done:false,n:1});
  LS.set('fr.vocab',vocab); }
function vocabList(){ var ul=$('vocabList'); ul.textContent=''; var list=vocab.filter(function(v){ return vocabMode==='mastered'?v.done:!v.done; });
  $('vocabNote').hidden=vocab.length>0; $('flashBtn').hidden=!vocab.some(function(v){ return !v.done; });
  list.slice(0,200).forEach(function(v){ var frag=document.createElement('span'); frag.appendChild(el('b',v.w)); if(v.def) frag.appendChild(el('em',v.def.split('\n')[0].slice(0,140))); else frag.appendChild(el('em',v.ctx.slice(0,120)));
    var l=li2(frag,v.book.slice(0,18),function(){ flashStart(v); },function(){ vocab=vocab.filter(function(x){ return x!==v; }); LS.set('fr.vocab',vocab); vocabList(); }); l.firstChild.classList.add('wrap'); ul.appendChild(l); });
  if(vocab.length&&!list.length){ var li=el('li'); li.appendChild(el('span',vocabMode==='mastered'?'No mastered words yet.':'Every word is mastered.','hint')); ul.appendChild(li); } }
segTabs('vocabSeg','.nopane',function(v){ vocabMode=v; vocabList(); });
var deck=[], card=null;
function flashStart(first){ deck=vocab.filter(function(v){ return !v.done&&v!==first; }).sort(function(){ return Math.random()-.5; }); if(first) deck.unshift(first); $('flash').hidden=false; flashNext(); }
function flashNext(){ card=deck.shift(); if(!card){ $('flash').hidden=true; toast('Deck finished'); vocabList(); return; }
  $('flashCount').textContent=(deck.length+1)+' to go'; $('flashWord').textContent=card.w; var re=new RegExp(card.w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi');
  $('flashCtx').textContent='“'+card.ctx.replace(re,'_____')+'”'+(card.book?' — '+card.book:''); $('flashDef').hidden=true; $('flashActs').hidden=false; $('flashJudge').hidden=true;
  try{ $('flash').scrollIntoView({block:'nearest'}); }catch(e){} }
$('flashBtn').addEventListener('click',function(){ flashStart(null); });
$('flashClose').addEventListener('click',function(){ $('flash').hidden=true; });
$('flashShow').addEventListener('click',function(){ var c=card, d=$('flashDef'); d.hidden=false; $('flashCtx').textContent='“'+c.ctx+'”'+(c.book?' — '+c.book:''); $('flashActs').hidden=true; $('flashJudge').hidden=false;
  if(c.def){ d.textContent=c.def; return; } d.textContent=navigator.onLine?'Looking up…':'Offline: no saved meaning.'; if(navigator.onLine) define(c.w).then(function(out){ c.def=defText(out); LS.set('fr.vocab',vocab); if(card===c) d.textContent=c.def; }).catch(function(){ if(card===c) d.textContent='No dictionary entry found.'; }); });
$('flashAgain').addEventListener('click',function(){ deck.push(card); flashNext(); });
$('flashKnow').addEventListener('click',function(){ card.done=true; LS.set('fr.vocab',vocab); flashNext(); });

/* ---------- search inside the book ---------- */
var findTok=0, found=null;
function norm(s){ return s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase(); }
function doFind(){ var q=$('findQ').value.trim(); if(q.length<2){ $('findNote').textContent='Type at least two letters.'; return; }
  var my=++findTok, nq=norm(q), list=$('findList'); list.textContent=''; var n=0, MAX=400;
  function add(page,text,pos,occ){ if(n>=MAX) return; n++; var a=Math.max(0,pos-50), b=Math.min(text.length,pos+q.length+60);
    var frag=document.createElement('span'); frag.appendChild(document.createTextNode((a>0?'…':'')+text.slice(a,pos).replace(/^\S*\s/,a>0?'':'$&'))); frag.appendChild(el('b',text.slice(pos,pos+q.length))); frag.appendChild(document.createTextNode(text.slice(pos+q.length,b)+(b<text.length?'…':'')));
    var vp=cur.sections?Math.floor(((cur.cum[page-1]||0)+pos)/VCH)+1:page;
    var l=li2(frag,'p. '+vp,function(){ found={q:nq,occ:occ}; jump(page,{find:true}); }); l.firstChild.classList.add('wrap'); list.appendChild(l); }
  function scan(page,text){ text=text.replace(/[^\n]*/g,'').replace(/[]/g,'').replace(/\s+/g,' '); var nt=norm(text), from=0, occ=0, i;
    while((i=nt.indexOf(nq,from))>=0&&n<MAX){ add(page,text,i,occ++); from=i+nq.length; } }
  if(cur.sections){ cur.sections.forEach(function(s,i){ scan(i+1,s); }); $('findNote').textContent=n?(n>=MAX?MAX+'+ matches. Showing the first '+MAX+'.':n+(n===1?' match':' matches')):'No matches.'; return; }
  if(cur.doc){ var p=1; (function step(){ if(my!==findTok) return; if(p>cur.pages||n>=MAX){ $('findNote').textContent=n?n+(n===1?' match':' matches'):'No matches.'; return; }
      $('findNote').textContent='Searching page '+p+' of '+cur.pages+'… '+n+' found'; var pp=p++; pdfPageText(cur.doc,pp).then(function(t){ scan(pp,t); setTimeout(step,0); }).catch(function(){ setTimeout(step,0); }); })(); } }
$('findGo').addEventListener('click',doFind);
$('findQ').addEventListener('keydown',function(e){ if(e.key==='Enter') doFind(); });
$('findBtn').addEventListener('click',function(){ if(!$('findSheet').hidden){ sheet(null); return; } sheet('findSheet'); setTimeout(function(){ try{ $('findQ').focus(); }catch(e){} },50); });
function applyFound(){ if(!found) return null; var occ=0, hit=-1, i0=0;
  if(found.para!=null){ i0=cur.sents.findIndex(function(s){ return s.para>=found.para; }); if(i0<0) i0=0; }
  for(var i=i0;i<cur.sents.length&&hit<0;i++){ var nt=norm(cur.sents[i].text), from=0, j; while((j=nt.indexOf(found.q,from))>=0){ if(occ===found.occ){ hit=i; break; } occ++; from=j+found.q.length; } }
  if(hit<0) hit=cur.sents.findIndex(function(s){ return norm(s.text).indexOf(found.q)>=0; });
  if(hit>=0){ var sp=$('text').querySelector('.s[data-i="'+hit+'"]'); if(sp){ var t=sp.textContent, k=norm(t).indexOf(found.q); if(k>=0){ sp.textContent=''; sp.appendChild(document.createTextNode(t.slice(0,k))); sp.appendChild(el('mark',t.slice(k,k+found.q.length),'found')); sp.appendChild(document.createTextNode(t.slice(k+found.q.length))); } } }
  found=null; return hit<0?0:hit; }
function clearFound(){ [].forEach.call($('text').querySelectorAll('mark.found'),function(m){ var sp=m.parentNode; sp.textContent=sp.textContent; }); }

/* ---------- X-Ray: people, places and terms ---------- */
var XSTOP=new Set(('I A An The And But Or If So Then When While Where What Who Why How This That These Those There Here It Its He She They We You His Her Their Our Your My Me Him Them Us '+
  'Mr Mrs Ms Miss Dr Sir Lady Lord Saint St Chapter Part Book Volume Prologue Epilogue Contents Page Yes No Not Oh Ah Well Now Just Still Yet Even Also Only Then Than After Before Once Upon '+
  'Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December '+
  'God One Two Three Four Five Six Seven Eight Nine Ten First Second Third Last Next All Some Any Every Each Both Either Neither None Nothing Something Everything Anything '+
  'In On At By For With Without From To Of Into Onto Over Under About Above Below Between Among Through During Since Until As Like Because Though Although Unless Whether '+
  'Do Does Did Is Are Was Were Be Been Being Have Has Had Can Could Will Would Shall Should May Might Must Let Please Thank Thanks Good Hello Dear OK Okay Perhaps Maybe Indeed Why '+
  'Der Die Das Und Le La Les Et El Los Las Y Il Lo Gli E De Het En').split(' '));
var xrayData=null;
function xray(){ sheet('xraySheet'); $('xrayHead').textContent='X-Ray'; $('xrayBack').hidden=true; var list=$('xrayList'); list.textContent='';
  if(cur.comic){ $('xrayNote').textContent='Comics have no text to scan.'; return; }
  if(xrayData&&xrayData.book===cur.book){ xrayShow(); return; }
  $('xrayNote').textContent='Reading the book…';
  var texts=[], my=cur.book;
  var got=cur.sections?Promise.resolve(cur.sections):(function(){ var out=[], p=1, max=Math.min(cur.pages,600);
    return new Promise(function(res){ (function step(){ if(cur.book!==my) return; if(p>max) return res(out); $('xrayNote').textContent='Reading page '+p+' of '+max+'…'; var pp=p++;
      pdfPageText(cur.doc,pp).then(function(t){ out[pp-1]=t; setTimeout(step,0); }).catch(function(){ out[pp-1]=''; setTimeout(step,0); }); })(); }); })();
  got.then(function(secs){ if(cur.book!==my) return; texts=secs; var counts={}, where={};
    var re=/(\p{Lu}[\p{Ll}’']+(?:[ -](?:\p{Lu}[\p{Ll}’']+|of|de|van|von|da|du|del|la|le)){0,3})/gu;
    texts.forEach(function(sec,si){ (sec||'').split(/\n{2,}/).forEach(function(par,pi){ if(par.charAt(0)===IMG) return; par=par.replace(HEAD,''); var m;
      re.lastIndex=0; while((m=re.exec(par))){ var name=m[1].replace(/[’']s$/,'').replace(/[ -](of|de|van|von|da|du|del|la|le)$/,''), before=par.slice(Math.max(0,m.index-3),m.index);
        var first=name.split(/[ -]/)[0]; if(XSTOP.has(first)&&name.indexOf(' ')<0) continue; if(XSTOP.has(first)){ name=name.slice(first.length+1); if(!name||XSTOP.has(name)) continue; }
        var start=m.index===0||/[.!?…:"“”‘—]\s*$/.test(before); if(start&&name.indexOf(' ')<0){ counts['~'+name]=(counts['~'+name]||0)+1; continue; }
        counts[name]=(counts[name]||0)+1; if(!where[name]) where[name]=[]; if(where[name].length<200) where[name].push([si+1,pi,m.index]); } }); });
    Object.keys(counts).forEach(function(k){ if(k.charAt(0)==='~'){ var n=k.slice(1); if(counts[n]) counts[n]+=counts[k]; delete counts[k]; } });
    var items=Object.keys(counts).filter(function(k){ return counts[k]>=3&&where[k]&&k.length>2; }).sort(function(a,b){ return counts[b]-counts[a]; });
    // fold single names into full names ("Elizabeth" into "Elizabeth Bennet") when the full name is common
    xrayData={book:my,items:items.slice(0,80).map(function(k){ return {name:k,n:counts[k],where:where[k]}; }),texts:texts}; xrayShow(); }); }
function xrayShow(){ var list=$('xrayList'); list.textContent=''; $('xrayHead').textContent='X-Ray'; $('xrayBack').hidden=true;
  $('xrayNote').textContent=xrayData.items.length?'Names and terms that come up most in this book. Tap one to see every place it appears.':'No names stood out in this book.';
  xrayData.items.forEach(function(it){ var first=it.where[0], vp=cur.sections?Math.floor((cur.cum[first[0]-1]||0)/VCH)+1:first[0];
    list.appendChild(li2(it.name,it.n+'×',function(){ xrayOne(it); })); }); }
function xrayOne(it){ var list=$('xrayList'); list.textContent=''; $('xrayHead').textContent=it.name; $('xrayBack').hidden=false; $('xrayNote').textContent=it.n+' mentions. Tap one to go there.';
  it.where.forEach(function(w){ var par=(xrayData.texts[w[0]-1]||'').split(/\n{2,}/)[w[1]]||'', a=Math.max(0,w[2]-60), b=Math.min(par.length,w[2]+it.name.length+70);
    var frag=document.createElement('span'); frag.appendChild(document.createTextNode((a?'…':'')+par.slice(a,w[2]).replace(HEAD,''))); frag.appendChild(el('b',it.name)); frag.appendChild(document.createTextNode(par.slice(w[2]+it.name.length,b)+(b<par.length?'…':'')));
    var vp=cur.sections?Math.floor(((cur.cum[w[0]-1]||0)+0)/VCH)+1:w[0];
    var l=li2(frag,'p. '+vp,function(){ found={q:norm(it.name),occ:0,para:w[1]}; jump(w[0],{find:true,para:w[1]}); }); l.firstChild.classList.add('wrap'); list.appendChild(l); }); }
$('xrayBack').addEventListener('click',xrayShow);
$('miXray').addEventListener('click',xray);

/* ---------- more menu ---------- */
$('miInfo').addEventListener('click',function(){ if(cur.book&&!cur.book.sample) bookInfo(cur.book); else toast('This is the built-in guide'); });
$('miCopy').addEventListener('click',function(){ var r=visibleRange(); copyText(cur.sents.slice(r[0],r[1]+1).map(function(s){ return s.text; }).join(' '),'Page text copied'); sheet(null); });
$('miStart').addEventListener('click',function(){ jump(1,0); });
$('miLock').addEventListener('click',function(){ showLock(true); });
$('miVoice').addEventListener('click',function(){ sheet(null); if(focusOn) focusMode(false); document.body.dataset.side='voice'; view('voice'); if(window.innerWidth>=720){ document.body.dataset.view='read'; viewNow='read'; volKeysSync(); } });
$('miFs').addEventListener('click',function(){ sheet(null); focusMode(!focusOn); });
$('miAuto').addEventListener('click',function(){ sheet(null); if(auto.on) stopAuto(); else startAuto(); });

/* ---------- auto scroll / auto page turn ---------- */
var auto={on:false,raf:0,t:0,last:0,wait:0};
function autoLabel(){ $('autoSpd').textContent=pg.on?Math.round(autoSecs())+' s':set.autoSpeed+' px/s'; }
function autoSecs(){ return Math.max(4,Math.round(2400/set.autoSpeed)); }
function startAuto(){ if(pdfOriginal()&&false) return; auto.on=true; $('autobar').hidden=false; autoLabel(); auto.last=performance.now(); auto.wait=0; keepOn(); auto.t=performance.now(); cancelAnimationFrame(auto.raf); auto.raf=requestAnimationFrame(autoStep); toast(pg.on?'Turning pages automatically':'Scrolling automatically'); }
function stopAuto(){ if(!auto.on) return; auto.on=false; cancelAnimationFrame(auto.raf); $('autobar').hidden=true; if(!playing) letOff(); }
function autoStep(now){ if(!auto.on) return; var dt=Math.min(100,now-auto.last); auto.last=now; poke();
  if(!$('scrim').hidden||locked){ auto.raf=requestAnimationFrame(autoStep); return; }
  if(pg.on||cur.comic){ if(now-auto.t>autoSecs()*1000){ auto.t=now; if(pg.screen<pg.screens-1||cur.page<cur.pages) nextScreen(); else stopAuto(); } }
  else { var p=$('page'); if(atBottom()){ auto.wait+=dt; if(auto.wait>1800){ auto.wait=0; if(cur.page<cur.pages) turn(cur.page+1,0); else stopAuto(); } }
    else { auto.acc=(auto.acc||0)+set.autoSpeed*dt/1000; if(auto.acc>=1){ var w=Math.floor(auto.acc); p.scrollTop+=w; auto.acc-=w; } } }
  auto.raf=requestAnimationFrame(autoStep); }
$('autoSlow').addEventListener('click',function(){ set.autoSpeed=Math.max(8,Math.round(set.autoSpeed/1.25)); saveSet(); autoLabel(); });
$('autoFast').addEventListener('click',function(){ set.autoSpeed=Math.min(300,Math.round(set.autoSpeed*1.25)); saveSet(); autoLabel(); });
$('autoStop').addEventListener('click',stopAuto);

/* ---------- gestures on the page ---------- */
var page=$('page'), lpT=null, lpHit=false, lpXY=null, touch=null, pinch=null, edge=null;
function wordAt(x,y){ var r=null; try{ if(document.caretRangeFromPoint) r=document.caretRangeFromPoint(x,y); else if(document.caretPositionFromPoint){ var p=document.caretPositionFromPoint(x,y); if(p){ r=document.createRange(); r.setStart(p.offsetNode,p.offset); } } }catch(e){}
  if(!r||!r.startContainer||r.startContainer.nodeType!==3) return ''; var t=r.startContainer.nodeValue, i=r.startOffset, W=/[\p{L}\p{N}'’\-]/u;
  var a=i, b=i; while(a>0&&W.test(t.charAt(a-1))) a--; while(b<t.length&&W.test(t.charAt(b))) b++; return t.slice(a,b).replace(/^['’\-]+|['’\-]+$/g,''); }
page.addEventListener('pointerdown',function(e){ if(e.pointerType==='mouse'&&e.button!==0) return; lpHit=false; lpXY=[e.clientX,e.clientY]; clearTimeout(lpT);
  var s=e.target.closest&&e.target.closest('.s'); if(!s) return;
  lpT=setTimeout(function(){ if(pinch) return; lpHit=true; var w=wordAt(lpXY[0],lpXY[1]); try{ if(navigator.vibrate) navigator.vibrate(12); }catch(x){} openNote(parseInt(s.dataset.i,10),w); },500); });
page.addEventListener('pointermove',function(e){ if(lpXY&&Math.hypot(e.clientX-lpXY[0],e.clientY-lpXY[1])>10) clearTimeout(lpT); });
['pointerup','pointercancel','pointerleave'].forEach(function(ev){ page.addEventListener(ev,function(){ clearTimeout(lpT); }); });
page.addEventListener('contextmenu',function(e){ e.preventDefault(); });
page.addEventListener('click',function(e){ if(lpHit){ lpHit=false; e.preventDefault(); e.stopPropagation(); return; }
  if(e.target.closest('button,a,input,select')) return; poke();
  var r=page.getBoundingClientRect(), x=(e.clientX-r.left)/r.width;
  var zone=x<0.3?-1:(x>0.7?1:0);
  if(zone&&set.tap!=='off'){ e.preventDefault(); if(zone>0||set.tap==='fwd') nextScreen(); else prevScreen(); return; }
  if(zone&&set.tap==='off'&&(e.clientY-r.top)<r.height*.7) zone=0;
  if(zone){ if(zone>0) nextScreen(); else prevScreen(); return; }
  var s=e.target.closest('.s'); if(playing&&s){ cur.idx=parseInt(s.dataset.i,10); speak(); return; }
  focusMode(!focusOn); },true);
page.addEventListener('touchstart',function(e){ var t=e.touches;
  if(t.length===2){ clearTimeout(lpT); touch=null; edge=null; pinch={d:Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY),size:set.size,zoom:cur.zoom,last:1}; return; }
  var r=page.getBoundingClientRect(), c=t[0];
  if(c.clientX-r.left<Math.max(28,r.width*0.07)&&!cur.comic){ edge={y:c.clientY,b:set.bright,moved:false}; }
  touch={x:c.clientX,y:c.clientY,t:Date.now()}; },{passive:true});
page.addEventListener('touchmove',function(e){ var t=e.touches;
  if(pinch&&t.length===2){ e.preventDefault(); var d=Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY), f=d/pinch.d; pinch.last=f;
    if(pdfOriginal()||cur.comic){ $('text').style.transformOrigin='center top'; $('text').style.transform='scale('+Math.max(0.5,Math.min(3,f))+')'; return; }
    var ns=Math.max(12,Math.min(40,Math.round(pinch.size*f))); if(ns!==set.size){ set.size=ns; applyText(); toast(ns+' px'); } return; }
  if(edge&&t.length===1){ var dy=t[0].clientY-edge.y; if(Math.abs(dy)>8||edge.moved){ edge.moved=true; e.preventDefault(); touch=null; set.bright=Math.max(0.2,Math.min(1,edge.b-dy/300)); applyLight(); toast('Brightness '+Math.round(set.bright*100)+'%'); } } },{passive:false});
page.addEventListener('touchend',function(e){
  if(pinch){ if(e.touches.length) return; var f=pinch.last;
    if(pdfOriginal()||cur.comic){ $('text').style.transform=''; cur.zoom=Math.max(1,Math.min(4,pinch.zoom*f)); if(cur.zoom<1.08) cur.zoom=1; pinch=null; var keep=cur.idx; render(); showIdx(keep); meta(); return; }
    pinch=null; saveSet(); showSet(); var keep2=pg.on?firstOnScreen(pg.screen):cur.idx; layout(); showIdx(keep2,false); meta(); lpHit=true; setTimeout(function(){ lpHit=false; },350); return; }
  if(edge&&edge.moved){ edge=null; saveSet(); lpHit=true; setTimeout(function(){ lpHit=false; },350); return; } edge=null;
  if(!touch) return; var c=e.changedTouches[0], dx=c.clientX-touch.x, dy=c.clientY-touch.y, quick=Date.now()-touch.t<700; touch=null;
  if(cur.zoom>1&&(pdfOriginal()||cur.comic)) return;
  if(Math.abs(dx)<60||Math.abs(dx)<Math.abs(dy)*1.8||!quick) return; lpHit=true; setTimeout(function(){ lpHit=false; },350);
  if(dx<0) nextScreen(); else prevScreen(); },{passive:true});
/* double tap zooms PDFs and comics */
var lastTap=0; page.addEventListener('dblclick',function(e){ if(!(pdfOriginal()||cur.comic)) return; cur.zoom=cur.zoom>1?1:2; render(); });
var scT=null; page.addEventListener('scroll',function(){ if(pg.on||pdfOriginal()) return; poke(); clearTimeout(scT); scT=setTimeout(function(){ if(playing) return; var i=firstVisible(); if(i!==cur.idx){ cur.idx=i; savePos(); meta(); } else meta(); },250); },{passive:true});
document.addEventListener('keydown',function(e){ if(e.target.closest&&e.target.closest('input,textarea,select')) return; if(viewNow!=='read'&&window.innerWidth<720) return;
  if(e.key==='ArrowRight'||e.key==='PageDown'||(e.key===' '&&!e.shiftKey)){ e.preventDefault(); nextScreen(); } else if(e.key==='ArrowLeft'||e.key==='PageUp'){ e.preventDefault(); prevScreen(); } });
/* volume buttons (Android) */
window.__vol=function(d){ if(locked) return; if(d>0) nextScreen(); else prevScreen(); };
function volKeysSync(){ var on=!!set.volKeys&&!locked&&(viewNow==='read'||window.innerWidth>=720)&&!!cur.book; nat('volumeKeys',on); }

/* ---------- display settings ---------- */
function chipset(id,key,after){ $(id).addEventListener('click',function(e){ var c=e.target.closest('[data-v]'); if(!c) return; set[key]=c.dataset.v; saveSet(); showSet(); if(after) after(); }); }
function relayout(){ var keep=pg.on?firstOnScreen(pg.screen):cur.idx; if(pdfOriginal()||cur.doc) render(); else layout(); showIdx(keep,false); mark(false); meta(); }
function fontChips(){ var box=$('fontChips'); box.textContent=''; Object.keys(FONTS).concat(userFonts.map(function(f){ return 'u:'+f.id; })).forEach(function(k){
  var b=document.createElement('button'); b.className='chip'; b.dataset.v=k; var uf=k.indexOf('u:')===0?userFonts.find(function(f){ return 'u:'+f.id===k; }):null;
  b.textContent=uf?uf.name:FONTS[k][0]; b.style.fontFamily=uf?'"UF'+uf.id+'"':FONTS[k][1]; box.appendChild(b); }); onChips('fontChips',set.font); }
chipset('fontChips','font',relayout); chipset('modeChips','mode',relayout); chipset('animChips','anim'); chipset('tapChips','tap');
chipset('pdfChips','pdfMode',function(){ cur.zoom=1; relayout(); });
$('themeChips').addEventListener('click',function(e){ var c=e.target.closest('[data-v]'); if(!c) return; set.theme=c.dataset.v; saveSet(); showSet(); if(pdfOriginal()) render(); });
['justify','hyph','bold','dual','statusBar','miniPlayer','grayCovers','volKeys'].forEach(function(k){ $(k).addEventListener('change',function(){ set[k]=$(k).checked; saveSet(); showSet(); if(k!=='volKeys'&&k!=='grayCovers') relayout(); volKeysSync(); }); });
['size','lh','para','indent','ls','mx','my'].forEach(function(k){ $(k).addEventListener('input',function(){ set[k]=parseFloat($(k).value); applyText(); });
  $(k).addEventListener('change',function(){ saveSet(); relayout(); }); });
$('sizeDn').addEventListener('click',function(){ set.size=Math.max(12,set.size-1); saveSet(); applyText(); relayout(); });
$('sizeUp').addEventListener('click',function(){ set.size=Math.min(40,set.size+1); saveSet(); applyText(); relayout(); });
$('bright').addEventListener('input',function(){ set.bright=parseFloat($('bright').value); applyLight(); }); $('bright').addEventListener('change',saveSet);
$('warmR').addEventListener('input',function(){ set.warm=parseFloat($('warmR').value); applyLight(); }); $('warmR').addEventListener('change',saveSet);
$('cBg').addEventListener('input',function(){ set.cBg=$('cBg').value; set.theme='custom'; showSet(); }); $('cBg').addEventListener('change',saveSet);
$('cFg').addEventListener('input',function(){ set.cFg=$('cFg').value; set.theme='custom'; showSet(); }); $('cFg').addEventListener('change',saveSet);
function onChips(id,val){ [].forEach.call($(id).children,function(c){ c.classList.toggle('on',c.dataset.v===val); }); }
function applyLight(){ $('dim').style.opacity=String(Math.max(0,1-set.bright)*0.85); $('warm').style.opacity=String(set.warm*0.42);
  $('bright').value=set.bright; $('brightOut').textContent=Math.round(set.bright*100)+'%'; $('warmR').value=set.warm; $('warmOut').textContent=set.warm?Math.round(set.warm*100)+'%':'Off'; }
function applyText(){ var de=document.documentElement, f=set.font, uf=f.indexOf('u:')===0;
  de.style.setProperty('--read-size',set.size+'px'); de.style.setProperty('--read-lh',set.lh); de.style.setProperty('--para',set.para+'em'); de.style.setProperty('--indent',set.indent+'em');
  de.style.setProperty('--ls',set.ls+'em'); de.style.setProperty('--rweight',set.bold?'600':'400'); de.style.setProperty('--mx',set.mx+'px'); de.style.setProperty('--my',set.my+'px');
  de.style.setProperty('--read',uf?'"UF'+f.slice(2)+'",Georgia,serif':(FONTS[f]||FONTS.literata)[1]);
  $('size').value=set.size; $('sizeOut').textContent=set.size+' px'; $('lh').value=set.lh; $('lhOut').textContent=(+set.lh).toFixed(2);
  $('para').value=set.para; $('paraOut').textContent=(+set.para).toFixed(1)+' em'; $('indent').value=set.indent; $('indentOut').textContent=set.indent?(+set.indent).toFixed(2)+' em':'None';
  $('ls').value=set.ls; $('lsOut').textContent=set.ls?((set.ls>0?'+':'')+Math.round(set.ls*100)+'%'):'Normal'; $('mx').value=set.mx; $('mxOut').textContent=set.mx+' px'; $('my').value=set.my; $('myOut').textContent=set.my+' px';
  if(!pg.on&&!pinch) return; }
function darkSys(){ try{ return window.matchMedia('(prefers-color-scheme: dark)').matches; }catch(e){ return false; } }
function hexRgb(h){ h=h.replace('#',''); if(h.length===3) h=h.split('').map(function(c){ return c+c; }).join(''); var n=parseInt(h,16); return [n>>16&255,n>>8&255,n&255]; }
function mix(a,b,t){ var x=hexRgb(a), y=hexRgb(b); return 'rgb('+x.map(function(v,i){ return Math.round(v+(y[i]-v)*t); }).join(',')+')'; }
function lum(h){ var c=hexRgb(h); return (0.299*c[0]+0.587*c[1]+0.114*c[2])/255; }
function applyTheme(){ var de=document.documentElement, t=set.theme, VARS=['--bg','--surface','--raised','--ink','--muted','--line','--accent','--on-accent','--mark','--mark-ink'];
  VARS.forEach(function(v){ de.style.removeProperty(v); });
  if(t==='auto'||t==='custom') de.removeAttribute('data-page'); else de.setAttribute('data-page',t);
  if(t==='custom'){ var bg=set.cBg, fg=set.cFg, dark=lum(bg)<0.45;
    de.style.setProperty('--surface',bg); de.style.setProperty('--bg',mix(bg,dark?'#000000':'#000000',dark?0.35:0.07)); de.style.setProperty('--raised',mix(bg,dark?'#ffffff':'#ffffff',dark?0.06:0.35));
    de.style.setProperty('--ink',fg); de.style.setProperty('--muted',mix(fg,bg,0.38)); de.style.setProperty('--line',mix(fg,bg,0.55)); de.style.setProperty('--accent',fg); de.style.setProperty('--on-accent',bg);
    de.style.setProperty('--mark',mix(bg,fg,0.18)); de.style.setProperty('--mark-ink',fg); de.style.colorScheme=dark?'dark':'light'; }
  else de.style.colorScheme='';
  var isDark=t==='night'||t==='black'||t==='slate'||(t==='auto'&&darkSys())||(t==='custom'&&lum(set.cBg)<0.45); de.setAttribute('data-dark',isDark?'1':'0');
  var sb=getComputedStyle(document.body).backgroundColor; var mc=document.querySelector('meta[name=theme-color]'); if(!mc){ mc=document.createElement('meta'); mc.name='theme-color'; document.head.appendChild(mc); } mc.content=sb; }
function themeSwatches(){ var box=$('themeChips'); box.textContent=''; THEMES.forEach(function(x){ var b=document.createElement('button'); b.className='swatch'; b.dataset.v=x[0]; b.textContent=x[1];
  if(x[0]==='custom'){ b.style.background=set.cBg; b.style.color=set.cFg; } else if(x[0]==='auto'){ b.style.background='linear-gradient(135deg,#E9E8E1 50%,#181817 50%)'; b.style.color='#fff'; b.style.textShadow='0 0 3px #000,0 0 2px #000'; } else { b.style.background=x[2]; b.style.color=x[3]; }
  box.appendChild(b); }); onChips('themeChips',set.theme); }
function showSet(){ var de=document.documentElement;
  $('rate').value=set.rate; $('rateOut').textContent=(+set.rate).toFixed(2).replace(/0$/,'')+'×';
  $('pitch').value=set.pitch; $('pitchOut').textContent=set.pitch<0.9?'Lower':set.pitch>1.1?'Higher':'Natural';
  $('volume').value=set.volume; $('volumeOut').textContent=Math.round(set.volume*100)+'%';
  $('gap').value=set.gap; $('gapOut').textContent=(set.gap/1000).toFixed(2)+' s';
  applyText(); applyTheme(); themeSwatches(); applyLight();
  $('page').classList.toggle('just',!!set.justify); $('page').classList.toggle('hyph',!!set.hyph);
  ['justify','hyph','bold','dual','statusBar','miniPlayer','grayCovers','volKeys'].forEach(function(k){ $(k).checked=!!set[k]; });
  $('volKeys').parentNode.hidden=!NATIVE;
  onChips('fontChips',set.font); onChips('modeChips',set.mode); onChips('animChips',set.anim); onChips('tapChips',set.tap); onChips('pdfChips',set.pdfMode);
  $('customRow').hidden=set.theme!=='custom'; $('cBg').value=set.cBg; $('cFg').value=set.cFg;
  $('foot').hidden=!set.statusBar; document.body.classList.toggle('mini',!!set.miniPlayer); de.setAttribute('data-gray',set.grayCovers?'1':'0');
  $('sleep').value=String(set.sleep); $('awake').checked=!!set.awake; $('follow').checked=!!set.follow; $('readHeads').checked=!!set.readHeads;
  $('artPick').value=(FoldArt.has(set.art)||set.art==='mine'||set.art.indexOf('p:')===0)?set.art:'rotate'; if(!$('artPick').value) $('artPick').value='rotate'; onChips('styleChips',set.artStyle); $('autoLock').checked=!!set.autoLock;
  $('speedBtn').textContent=(+set.rate).toFixed(2).replace(/\.?0+$/,'')+'×'; $('libSort').value=set.libSort;
  [].forEach.call($('presets').children,function(c){ var p=PRESETS[c.dataset.p]; c.classList.toggle('on',p.rate===set.rate&&p.pitch===set.pitch&&p.gap===set.gap); }); }
try{ window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change',function(){ applyTheme(); }); }catch(e){}

/* your own font files */
var userFonts=[];
function loadFont(f){ try{ var ff=new FontFace('UF'+f.id,f.data); return ff.load().then(function(x){ document.fonts.add(x); return true; }).catch(function(){ return false; }); }catch(e){ return Promise.resolve(false); } }
$('fontFile').addEventListener('change',function(e){ var file=e.target.files&&e.target.files[0]; e.target.value=''; if(!file) return;
  file.arrayBuffer().then(function(buf){ var f={id:Date.now().toString(36),name:file.name.replace(/\.(ttf|otf|woff2?)$/i,'').replace(/[-_]+/g,' ').slice(0,24),data:buf};
    return loadFont(f).then(function(ok){ if(!ok){ toast('That font file could not be read'); return; } storePut('fonts',f); userFonts.push(f); set.font='u:'+f.id; saveSet(); fontChips(); showSet(); relayout(); toast('Font added'); }); }); });

/* ---------- voice controls ---------- */
function langName(code){ try{ var n=new Intl.DisplayNames(undefined,{type:'language'}).of(code); return n||code; }catch(e){ return code; } }
function fillVoices(){ var vs=voices(); $('noSpeech').hidden=!!synth&&vs.length>0;
  var langs=[]; vs.forEach(function(v){ var l=v.lang.replace('_','-'); if(langs.indexOf(l)<0) langs.push(l); });
  langs.sort(function(a,b){ return langName(a).localeCompare(langName(b)); });
  if(!set.lang||langs.indexOf(set.lang)<0){ var nav=(navigator.language||'en-US'); set.lang=langs.indexOf(nav)>=0?nav:(langs.find(function(l){ return l.slice(0,2)===nav.slice(0,2); })||langs[0]||''); }
  var ls=$('lang'); ls.textContent=''; langs.forEach(function(l){ var o=document.createElement('option'); o.value=l; o.textContent=langName(l); ls.appendChild(o); }); ls.value=set.lang;
  var sel=$('voice'); sel.textContent=''; var mine=vs.filter(function(v){ return v.lang.replace('_','-')===set.lang; });
  mine.forEach(function(v,i){ var o=document.createElement('option'); o.value=v.voiceURI; o.textContent=(v.name||('Voice '+(i+1)))+(v.localService?'':' (online)'); sel.appendChild(o); });
  if(!mine.some(function(v){ return v.voiceURI===set.voiceURI; })) set.voiceURI=mine[0]?mine[0].voiceURI:'';
  sel.value=set.voiceURI;
  $('voiceHint').textContent=vs.length?(mine.length+(mine.length===1?' voice':' voices')+' for this language. More can be added in your phone’s text-to-speech settings.'):''; }
['rate','pitch','volume','gap'].forEach(function(k){
  $(k).addEventListener('input',function(){ set[k]=parseFloat($(k).value); showSet(); });
  $(k).addEventListener('change',function(){ saveSet(); restartIfPlaying(); }); });
$('presets').addEventListener('click',function(e){ var c=e.target.closest('.chip'); if(!c) return; Object.assign(set,PRESETS[c.dataset.p]); saveSet(); showSet(); restartIfPlaying(); });
$('lang').addEventListener('change',function(){ set.lang=$('lang').value; set.voiceURI=''; fillVoices(); saveSet(); restartIfPlaying(); });
$('voice').addEventListener('change',function(){ set.voiceURI=$('voice').value; saveSet(); restartIfPlaying(); });
$('preview').addEventListener('click',function(){ if(!synth) return; pause(); var u=utter('This is how I sound at this speed and tone.'); live=[u]; synth.speak(u); });
$('sleep').addEventListener('change',function(){ set.sleep=parseInt($('sleep').value,10)||0; saveSet(); if(playing) armSleep(); });
$('awake').addEventListener('change',function(){ set.awake=$('awake').checked; saveSet(); if(playing){ letOff(); keepOn(); } });
$('follow').addEventListener('change',function(){ set.follow=$('follow').checked; saveSet(); });
$('readHeads').addEventListener('change',function(){ set.readHeads=$('readHeads').checked; saveSet(); });
$('artPick').addEventListener('change',function(){ set.art=$('artPick').value; artI=0; saveSet(); if(locked){ drawArt(); artCycle(true); } });
$('picFile').addEventListener('change',function(e){ addPics(e.target.files); e.target.value=''; });
$('picClear').addEventListener('click',function(){ var b=$('picClear'); if(b.dataset.sure!=='1'){ b.dataset.sure='1'; b.textContent='Tap again to remove'; setTimeout(function(){ b.dataset.sure=''; b.textContent='Remove all'; },3000); return; }
  userArt.forEach(function(r){ storeDel('art',r.id); }); userArt=[]; clearArtCache(); b.dataset.sure=''; b.textContent='Remove all'; picNote(); });
chipset('styleChips','artStyle',function(){ clearArtCache(); if(locked) drawArt(); });
$('autoLock').addEventListener('change',function(){ set.autoLock=$('autoLock').checked; saveSet(); });
$('reset').addEventListener('click',function(){ ['rate','pitch','volume','gap','sleep'].forEach(function(k){ set[k]=DEF[k]; }); saveSet(); showSet(); restartIfPlaying(); });


/* ---------- voice switcher: every installed voice, grouped by accent ---------- */
var SAMPLES={en:'Hello. This is how I sound reading your book.',fil:'Kumusta. Ganito ang tunog ko habang binabasa ang iyong libro.',tl:'Kumusta. Ganito ang tunog ko habang binabasa ang iyong libro.',
  ja:'こんにちは。これが本を読むときの私の声です。',sw:'Habari. Hivi ndivyo ninavyosikika nikisoma kitabu chako.',af:'Hallo. So klink ek as ek jou boek lees.',zu:'Sawubona. Yile ndlela engizwakala ngayo lapho ngifunda incwadi yakho.',
  xh:'Molo. Ndiyakuvakala ngolu hlobo xa ndifunda incwadi yakho.',fr:'Bonjour. Voici ma voix quand je lis votre livre.',es:'Hola. Así sueno cuando leo tu libro.',de:'Hallo. So klinge ich, wenn ich dein Buch lese.',
  pt:'Olá. É assim que eu soo lendo o seu livro.',it:'Ciao. Ecco come suono leggendo il tuo libro.',nl:'Hallo. Zo klink ik als ik je boek voorlees.',zh:'你好。这是我朗读你的书时的声音。','zh-TW':'你好。這是我朗讀你的書時的聲音。',yue:'你好。呢個係我讀你本書嘅聲音。','yue-HK':'你好。呢個係我讀你本書嘅聲音。','zh-HK':'你好。呢個係我讀你本書嘅聲音。',cmn:'你好。这是我朗读你的书时的声音。',ko:'안녕하세요. 책을 읽을 때 제 목소리는 이렇습니다.',
  hi:'नमस्ते। आपकी किताब पढ़ते समय मेरी आवाज़ ऐसी है।',ar:'مرحبا. هكذا يبدو صوتي عندما أقرأ كتابك.',ru:'Здравствуйте. Так звучит мой голос, когда я читаю вашу книгу.',yo:'Bawo ni. Bayi ni ohun mi nigba ti mo n ka iwe re.',ha:'Sannu. Haka muryata take idan ina karanta littafinka.',am:'ሰላም። መጽሐፍዎን ሳነብ ድምፄ እንዲህ ነው።'};
var REGION_HINT={GB:'British',US:'American',AU:'Australian',IN:'Indian',NG:'Nigerian',ZA:'South African',KE:'Kenyan',IE:'Irish',CA:'Canadian',PH:'Filipino',JP:'Japanese',GH:'Ghanaian',TZ:'Tanzanian',NZ:'New Zealand',SG:'Singaporean',CN:'Mainland Chinese',TW:'Taiwanese',HK:'Hong Kong',RU:'Russian',FR:'French',ES:'Spanish (Spain)',MX:'Mexican',IT:'Italian',BE:'Belgian',CH:'Swiss',AR:'Argentinian',CO:'Colombian',CL:'Chilean'};
var ALIAS={zh:'chinese mandarin putonghua',cmn:'chinese mandarin',yue:'chinese cantonese',ru:'russian',ja:'japanese',fil:'filipino tagalog',tl:'filipino tagalog',sw:'swahili kenya african',af:'afrikaans african south',zu:'zulu african south',xh:'xhosa african south',yo:'yoruba african nigeria',ha:'hausa african nigeria',am:'amharic african ethiopia',en:'english',fr:'french francais',es:'spanish espanol',it:'italian italiano'};
var favVoices=LS.get('fr.favVoices',[]), vsF='all';
function vlang(v){ return (v.lang||'').replace('_','-'); }
function vGroups(){ var g={}; voices().forEach(function(v){ var l=vlang(v); (g[l]=g[l]||[]).push(v); }); Object.keys(g).forEach(function(l){ g[l].sort(function(a,b){ return (b.localService?1:0)-(a.localService?1:0)||a.name.localeCompare(b.name); }); }); return g; }
function vLabel(v){ var l=vlang(v), list=vGroups()[l]||[v], i=list.indexOf(v)+1;
  var m=/-x-([a-z]{3})-/i.exec(v.name||''); return 'Voice '+(i||1)+(m?' ('+m[1].toUpperCase()+')':''); }
function accent(l){ var r=(l.split('-')[1]||'').toUpperCase(); return REGION_HINT[r]?REGION_HINT[r]+' accent':''; }
function curVoice(){ return pickVoice(); }
function vsNow(){ var v=curVoice(); $('vsNow').textContent=v?('Reading with '+langName(vlang(v))+' · '+vLabel(v)+(cur.book&&cur.book.voice?' · just for this book':'')):'No voice chosen yet.';
  $('vsBook').checked=!!(cur.book&&cur.book.voice); $('vsBook').parentNode.hidden=!cur.book||!!cur.book.sample; }
function vsFilters(){ var box=$('vsFilter'); box.textContent=''; var g=vGroups(), fams={};
  Object.keys(g).forEach(function(l){ var f=l.split('-')[0]; fams[f]=(fams[f]||0)+g[l].length; });
  var items=[['all','All',voices().length],['fav','Favourites',favVoices.length]];
  Object.keys(fams).sort(function(a,b){ return langName(a).localeCompare(langName(b)); }).forEach(function(f){ items.push([f,langName(f),fams[f]]); });
  items.forEach(function(x){ var b=document.createElement('button'); b.className='chip'+(vsF===x[0]?' on':''); b.textContent=x[1]; var sm=document.createElement('small'); sm.textContent=x[2]; b.appendChild(sm);
    b.addEventListener('click',function(){ vsF=x[0]; vsFilters(); vsList(); }); box.appendChild(b); }); }
function vsList(){ var box=$('vsList'); box.textContent=''; var g=vGroups(), q=($('vsQ').value||'').trim().toLowerCase(), cv=curVoice(), shown=0;
  var langs=Object.keys(g).sort(function(a,b){ return langName(a).localeCompare(langName(b)); });
  if(!voices().length){ var p0=document.createElement('p'); p0.className='hint'; p0.textContent=NATIVE?'No voices found yet. Tap Download voices below.':'This browser has no speech voices.'; box.appendChild(p0); return; }
  langs.forEach(function(l){ var list=g[l].filter(function(v){ if(vsF==='fav'&&favVoices.indexOf(v.voiceURI)<0) return false; if(vsF!=='all'&&vsF!=='fav'&&l.split('-')[0]!==vsF) return false;
      if(q){ var hay=(langName(l)+' '+l+' '+accent(l)+' '+(ALIAS[l.split('-')[0]]||'')+(/HK/i.test(l)&&l.indexOf('zh')===0?' cantonese':'')+' '+v.name+' '+(l.split('-')[1]?langName(l.split('-')[0]):'')).toLowerCase(); if(hay.indexOf(q)<0) return false; } return true; });
    if(!list.length) return;
    var h=document.createElement('div'); h.className='vgh'; h.textContent=langName(l); box.appendChild(h);
    list.forEach(function(v){ shown++; var row=document.createElement('div'); row.className='vrow'+(cv&&cv.voiceURI===v.voiceURI?' on':'');
      var pk=document.createElement('button'); pk.className='pick'; var b=document.createElement('b'); b.textContent=vLabel(v); var sm=document.createElement('small'); sm.textContent=(v.localService?'Works offline':'Needs internet')+' · '+v.name;
      pk.appendChild(b); pk.appendChild(sm); pk.addEventListener('click',function(){ chooseVoice(v); });
      var pv=document.createElement('button'); pv.className='sm'; pv.textContent='▶'; pv.setAttribute('aria-label','Preview '+vLabel(v)); pv.addEventListener('click',function(){ previewVoice(v); });
      var fv=document.createElement('button'); fv.className='sm'; var isF=favVoices.indexOf(v.voiceURI)>=0; fv.textContent=isF?'★':'☆'; fv.setAttribute('aria-label',isF?'Remove from favourites':'Add to favourites');
      fv.addEventListener('click',function(){ var i=favVoices.indexOf(v.voiceURI); if(i>=0) favVoices.splice(i,1); else favVoices.push(v.voiceURI); LS.set('fr.favVoices',favVoices); vsFilters(); vsList(); });
      row.appendChild(pk); row.appendChild(pv); row.appendChild(fv); box.appendChild(row); }); });
  if(!shown){ var p=document.createElement('p'); p.className='hint'; p.textContent=vsF==='fav'?'Tap ☆ next to a voice to keep it here.':'No installed voice matches. Download it with the button below.'; box.appendChild(p); } }
function previewVoice(v){ if(!synth) return; if(playing) pause(); var l=vlang(v), f=l.split('-')[0], bookLine=cur.sents[cur.idx]&&!cur.sents[cur.idx].img&&cur.sents[cur.idx].text;
  var t=($('vsBookText').checked&&bookLine)?bookLine:(SAMPLES[l]||SAMPLES[f]||bookLine||SAMPLES.en);
  var u=NATIVE?{text:t}:new SpeechSynthesisUtterance(t); u.voice=v; u.lang=l; u.rate=set.rate; u.pitch=set.pitch; u.volume=set.volume; synth.cancel(); live=[u]; synth.speak(u); }
function chooseVoice(v){ var l=vlang(v);
  if(cur.book&&!cur.book.sample&&$('vsBook').checked){ cur.book.voice={uri:v.voiceURI,lang:l}; dbPut(cur.book,true); }
  else { if(cur.book&&cur.book.voice){ delete cur.book.voice; dbPut(cur.book,true); } set.voiceURI=v.voiceURI; set.lang=l; saveSet(); fillVoices(); }
  vsNow(); vsList(); toast(langName(l)+' · '+vLabel(v)); restartIfPlaying(); }
$('vsBook').addEventListener('change',function(){ var v=curVoice(); if(!cur.book||cur.book.sample) return;
  if($('vsBook').checked&&v){ cur.book.voice={uri:v.voiceURI,lang:vlang(v)}; dbPut(cur.book,true); toast('This book keeps its own voice'); }
  else if(!$('vsBook').checked&&cur.book.voice){ delete cur.book.voice; dbPut(cur.book,true); restartIfPlaying(); }
  vsNow(); vsList(); });
function openVoices(){ if(NATIVE) NS._v=null; vsF=favVoices.length?'fav':'all'; if(vsF==='fav'&&!voices().some(function(v){ return favVoices.indexOf(v.voiceURI)>=0; })) vsF='all';
  $('vsQ').value=''; vsNow(); vsFilters(); vsList(); sheet('voiceSheet'); }
$('voiceBtn').addEventListener('click',function(){ if(!$('voiceSheet').hidden){ sheet(null); return; } openVoices(); });
$('allVoices').addEventListener('click',openVoices);
$('vsQ').addEventListener('input',function(){ vsF='all'; vsFilters(); vsList(); });
$('vsRefresh').addEventListener('click',function(){ if(NATIVE) NS._v=null; fillVoices(); vsFilters(); vsList(); toast(voices().length+' voices'); });
function openAction(a){ if(!NATIVE||typeof window.AndroidTTS.openAction!=='function') return false; try{ return !!window.AndroidTTS.openAction(a); }catch(e){ return false; } }
$('vsInstall').addEventListener('click',function(){ if(!openAction('android.speech.tts.engine.INSTALL_TTS_DATA')&&!openAction('com.android.settings.TTS_SETTINGS')) toast('Open Settings › Text-to-speech output on your phone'); });
$('vsSettings').addEventListener('click',function(){ if(!openAction('com.android.settings.TTS_SETTINGS')) toast('Open Settings › Text-to-speech output on your phone'); });
document.addEventListener('visibilitychange',function(){ if(document.visibilityState==='visible'&&NATIVE){ NS._v=null; fillVoices(); if(!$('voiceSheet').hidden){ vsFilters(); vsList(); } } });

/* ---------- player controls ---------- */
$('play').addEventListener('click',function(){ if(playing) pause(); else play(); });
$('prevS').addEventListener('click',function(){ if(cur.idx>0){ cur.idx--; if(playing) speak(); else { mark(true); savePos(); meta(); } } else if(cur.page>1) turn(cur.page-1,LAST); });
$('nextS').addEventListener('click',function(){ if(cur.idx<cur.sents.length-1){ cur.idx++; if(playing) speak(); else { mark(true); savePos(); meta(); } } else if(cur.page<cur.pages) turn(cur.page+1,0); });
$('prevPage').addEventListener('click',prevScreen);
$('nextPage').addEventListener('click',nextScreen);
var seeking=false;
$('seek').addEventListener('input',function(){ seeking=true; var v=+$('seek').value; $('pgNow').textContent=v; var l=locateV(v), ci=chapterAt(l.page,0); status(ci>=0?cur.chapters[ci].title:''); });
$('seek').addEventListener('change',function(){ seeking=false; status(''); var l=locateV(parseInt($('seek').value,10)); jump(l.page,{f:l.f}); });
$('speedBtn').addEventListener('click',function(){ var steps=[0.75,1,1.25,1.5,1.75,2,2.5], i=steps.findIndex(function(s){ return s>set.rate+0.001; });
  set.rate=steps[i<0?0:i]; saveSet(); showSet(); restartIfPlaying(); });

/* idx objects: {f:fraction}, {para:n}, {find:true} are resolved after the page loads */
var _loadPage=loadPage;
loadPage=function(n,idx){ if(idx&&typeof idx==='object'&&(idx.para!=null||idx.find)){ var o=idx;
    return _loadPage(n,0).then(function(){ var i=0; if(o.find) i=applyFound(); else { i=cur.sents.findIndex(function(s){ return s.para>=o.para; }); if(i<0) i=0; }
      cur.idx=i; showIdx(i,false); mark(false); meta(); savePos(); }); }
  return _loadPage(n,idx); };

/* ---------- backup and restore ---------- */
function backupData(){ return {app:'Fold Reader',v:2,copyright:'© 2026 Leigh McEnderry',made:new Date().toISOString(),settings:set,stats:stats.data,vocab:vocab,collections:collections,
  books:books.filter(function(b){ return !b.sample; }).map(function(b){ return {key:metaKey(b),file:b.file,name:b.name,author:b.author,titled:b.titled,pos:b.pos,marks:b.marks,annos:b.annos,cols:b.cols,finished:b.finished,finishedAt:b.finishedAt,prog:b.prog,ms:stats.data.books[b.id]||0}; })}; }
$('bkExport').addEventListener('click',function(){ copyText(JSON.stringify(backupData()),'Backup copied. Paste it somewhere safe, such as an email to yourself.'); });
$('bkSave').addEventListener('click',function(){ saveFile('fold-reader-backup-'+dayKey()+'.json',JSON.stringify(backupData(),null,1),'application/json'); });
function restore(text){ var d; try{ d=JSON.parse(text); }catch(e){ toast('That is not a Fold Reader backup'); return; } if(!d||d.app!=='Fold Reader'){ toast('That is not a Fold Reader backup'); return; }
  if(d.settings){ Object.keys(d.settings).forEach(function(k){ if(k in DEF) set[k]=d.settings[k]; }); saveSet(); }
  if(d.stats&&d.stats.days){ Object.keys(d.stats.days).forEach(function(k){ var a=stats.data.days[k], b=d.stats.days[k]; if(!a||b.ms>a.ms) stats.data.days[k]=b; }); stats.flush(); }
  if(d.vocab) d.vocab.forEach(function(v){ if(!vocab.some(function(x){ return x.w===v.w&&x.book===v.book; })) vocab.push(v); }); LS.set('fr.vocab',vocab);
  if(d.collections) d.collections.forEach(function(c){ if(collections.indexOf(c)<0) collections.push(c); }); saveCols();
  var matched=0, waiting=0;
  (d.books||[]).forEach(function(m){ var b=books.find(function(x){ return !x.sample&&(metaKey(x)===m.key||(m.file&&x.file===m.file)); });
    if(b){ ['name','author','pos','marks','annos','cols','finished','finishedAt','prog','titled'].forEach(function(f){ if(m[f]!=null) b[f]=m[f]; }); if(m.ms) stats.data.books[b.id]=Math.max(stats.data.books[b.id]||0,m.ms); dbPut(b,true); matched++; }
    else { pendingMeta=pendingMeta.filter(function(p){ return p.key!==m.key; }); pendingMeta.push(m); waiting++; } });
  LS.set('fr.pendingMeta',pendingMeta); stats.flush(); showSet(); shelf(); insights();
  toast('Restored'+(matched?' '+matched+' books':'')+(waiting?', '+waiting+' waiting for their files':'')); if(cur.book&&!cur.book.sample) openBook(cur.book); }
$('bkFile').addEventListener('change',function(e){ var f=e.target.files&&e.target.files[0]; e.target.value=''; if(f) f.text().then(restore); });
$('bkPaste').addEventListener('click',function(){ try{ navigator.clipboard.readText().then(restore,function(){ toast('Clipboard not available here. Use Restore from file.'); }); }catch(e){ toast('Clipboard not available here.'); } });

/* ---------- views ---------- */
function view(v){ if(v!=='read') stopAuto(); viewNow=v; document.body.dataset.view=v; if(v!=='read') document.body.dataset.side=v;
  [].forEach.call($('tabs').children,function(b){ b.classList.toggle('on',b.dataset.v===v); });
  [].forEach.call($('sidetabs').children,function(b){ b.classList.toggle('on',b.dataset.v===document.body.dataset.side); });
  LS.set('fr.view',v); if(v==='stats') insights(); if(v==='shelf') todayCard(); volKeysSync();
  if(v==='read') setTimeout(function(){ var keep=pg.on?firstOnScreen(pg.screen):cur.idx; layout(); showIdx(keep,false); meta(); },30); }
$('tabs').addEventListener('click',function(e){ var b=e.target.closest('button'); if(b){ sheet(null); view(b.dataset.v); } });
$('sidetabs').addEventListener('click',function(e){ var b=e.target.closest('button'); if(b){ document.body.dataset.side=b.dataset.v; view(b.dataset.v); if(window.innerWidth>=720){ document.body.dataset.view='read'; viewNow='read'; volKeysSync(); } } });

/* Android back button: close whatever is on top before leaving the app */
window.__back=function(){ if(locked) return true; if(!$('scrim').hidden){ sheet(null); return true; } if(!$('flash').hidden){ $('flash').hidden=true; return true; } if(auto.on){ stopAuto(); return true; } if(focusOn){ focusMode(false); return true; }
  if(window.innerWidth<720&&document.body.dataset.view!=='shelf'){ view('shelf'); return true; } return false; };

/* ---------- start ---------- */
(function(){ var sel=$('artPick'), o=document.createElement('option'); o.value='rotate'; o.textContent='All drawings, 20 seconds each'; sel.appendChild(o);
  [['mine','Only my own pictures'],['p:cat','Cat, from a photograph'],['p:raccoon','Raccoon, from a photograph']].forEach(function(x){ var p=document.createElement('option'); p.value=x[0]; p.textContent=x[1]; sel.appendChild(p); });
  FoldArt.list.forEach(function(x){ var p=document.createElement('option'); p.value=x[0]; p.textContent=x[1]; sel.appendChild(p); }); })();
fontChips(); showSet(); fillVoices(); picNote(); libViewIcon(); todayCard();
$('filePick').setAttribute('accept','.epub,.kepub,.pdf,.mobi,.azw,.azw3,.prc,.pdb,.fb2,.zip,.cbz,.docx,.rtf,.txt,.text,.md,.markdown,.htm,.html,.xhtml,application/pdf,application/epub+zip,text/*,application/zip,application/octet-stream,application/x-mobipocket-ebook,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/rtf');
if(NATIVE) $('filePick').removeAttribute('accept');
if(!synth) $('envNote').hidden=false;
if(synth){ try{ synth.addEventListener('voiceschanged',fillVoices); }catch(e){ synth.onvoiceschanged=fillVoices; } setTimeout(fillVoices,800); }
var BOOT_LAST=LS.get('fr.last',''), BOOT_VIEW=LS.get('fr.view','read');
document.body.dataset.side='shelf';
cur.book=SAMPLE; books=[SAMPLE]; useSections(SAMPLE.sections); cur.chapters=SAMPLE.sections.map(function(s,i){ return {title:s.split('\n')[0].replace(HEAD,''),level:0,page:i+1,para:0}; });
shelf(); view('shelf');
loadPage(SAMPLE.pos.page||1,SAMPLE.pos.sent||0);
idb().then(function(){ return storeAll('fonts'); }).then(function(fs){ return Promise.all(fs.map(function(f){ return loadFont(f).then(function(ok){ if(ok) userFonts.push(f); }); })); }).then(function(){ fontChips(); applyText(); })
  .then(function(){ return storeAll('art'); }).then(function(pics){ return Promise.all(pics.map(loadPic)).then(function(l){ userArt=l.filter(function(x){ return x.img; }); picNote(); }); })
  .then(function(){ return storeAll('books'); }).then(function(saved){ saved.forEach(function(b){ if(!b.cols) b.cols=[]; if(b.annos) b.annos.forEach(function(a){ if(a.hl===true) a.hl='yellow'; }); });
    mem=saved.slice(); books=saved.concat([SAMPLE]); shelf();
    var last=BOOT_LAST, b=saved.find(function(x){ return x.id===last; });
    var go=b?openBook(b).then(function(){ shelf(); view(BOOT_VIEW||'read'); }):Promise.resolve(saved.length?view(BOOT_VIEW==='read'?'shelf':BOOT_VIEW):(last==='sample'&&BOOT_VIEW==='read'?view('read'):null));
    return go; }).then(openIncoming);
window.addEventListener('pagehide',function(){ flushPuts(); stats.flush(); if(synth) synth.cancel(); });
window.FoldReader={version:'2.0',copyright:'© 2026 Leigh McEnderry. All rights reserved.',_cur:function(){ return cur; },_pg:function(){ return pg; },_set:set,_addFiles:addFiles,_view:view,_open:function(i){ return openBook(books[i]); },_books:function(){ return books; }};
})();
