/* ============================================================
   Gestão conjunta: salvar cada lançamento separado
   Quem usa o app sozinho não passa por aqui.
   ============================================================ */
const CasaSync=(()=>{
  const cp=v=>JSON.parse(JSON.stringify(v));
  /* texto igual para conteúdo igual, mesmo com os campos em outra ordem (o banco reordena) */
  const txt=v=>Array.isArray(v)?'['+v.map(x=>txt(x===undefined?null:x)).join()+']':v&&typeof v==='object'?'{'+Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+txt(v[k])).join()+'}':JSON.stringify(v===undefined?null:v);
  /* um documento do app vira várias linhas */
  function partes(k,data){const p=parseKey(k),o={},d=data||{};
    if(!p||p.settings)return o;
    if(p.cartoes||p.metas)(d.lista||[]).forEach(x=>{o['l:'+x.id]=x;});
    else if(p.cc){(d.compras||[]).forEach(x=>{o['c:'+x.id]=x;});for(const c in d.faturas||{})o['f:'+c]=d.faturas[c];}
    else if(p.cfg){o.meta=d.meta||0;(d.plan||[]).forEach((v,i)=>{o['p:'+i]=v||0;});
      (d.bancos||[]).forEach((b,i)=>{o['b:'+b]=i;});
      for(const b in d.patrimonio||{})(d.patrimonio[b]||[]).forEach((v,i)=>{if(v!=null)o['s:'+i+':'+b]=v;});
      for(const b in d.donos||{})if((d.bancos||[]).includes(b))o['d:'+b]=d.donos[b];for(const c in d.iniciais||{})o['a:'+c]=d.iniciais[c];}
    else (d.items||[]).forEach(x=>{o['i:'+x.id]=x;});
    return o;}
  /* e as linhas voltam a ser o documento */
  function monta(k,o,antes){const p=parseKey(k),ids=Object.keys(o),de=(pre)=>{const l=ids.filter(i=>i.startsWith(pre)),pos={};
      (antes||[]).forEach((x,i)=>{pos[pre+x.id]=i;});return l.sort((a,b)=>(pos[a]??1e9)-(pos[b]??1e9)||(a<b?-1:1)).map(i=>cp(o[i]));};
    if(p.cartoes||p.metas)return {lista:de('l:')};
    if(p.cc){const f={};ids.filter(i=>i.startsWith('f:')).forEach(i=>{f[i.slice(2)]=cp(o[i]);});return {ano:p.y,mes:p.m+1,compras:de('c:'),faturas:f};}
    if(p.cfg){const bancos=ids.filter(i=>i.startsWith('b:')).sort((a,b)=>o[a]-o[b]||(a<b?-1:1)).map(i=>i.slice(2)),pat={};
      ids.forEach(i=>{const r=/^s:(\d+):([\s\S]*)$/.exec(i);if(r)(pat[r[2]]=pat[r[2]]||Array(12).fill(null))[+r[1]]=o[i];});
      const sub=p=>Object.fromEntries(ids.filter(i=>i.startsWith(p)).map(i=>[i.slice(2),o[i]])),donos=sub('d:'),iniciais=sub('a:');
      return {...(Object.keys(donos).length?{donos}:{}),...(Object.keys(iniciais).length?{iniciais}:{}),meta:o.meta||0,plan:Array.from({length:12},(_,i)=>o['p:'+i]||0),bancos,patrimonio:pat};}
    return {ano:p.y,mes:p.m+1,items:de('i:')};}

  /* base: { doc: { id: {d,t,x(apagado),s(falta enviar)} } } */
  function nova(){return {itens:{},ate:null};}
  function vivos(B,k){const o={},l=B.itens[k]||{};for(const i in l)if(!l[i].x)o[i]=l[i].d;return o;}
  /* o app gravou um documento: descobre só o que mudou */
  function gravou(B,k,data,agora=Date.now()){const l=B.itens[k]||(B.itens[k]={}),n=partes(k,data);let q=0;
    const marca=(i,v)=>{const a=l[i];l[i]={...v,t:Math.max(agora,a?a.t+1:0),s:1};q++;};
    for(const i in n){const a=l[i];if(!a||a.x||txt(a.d)!==txt(n[i]))marca(i,{d:cp(n[i])});}
    for(const i in l)if(!l[i].x&&!(i in n))marca(i,{x:1});
    return q;}
  /* chegaram linhas da nuvem: devolve quais documentos mudaram */
  function chegou(B,linhas){const mud=new Set();
    for(const r of linhas){const l=B.itens[r.doc]||(B.itens[r.doc]={}),a=l[r.id],t=+r.t;
      if(!B.ate||r.atualizado_em>B.ate)B.ate=r.atualizado_em;
      if(a&&a.s&&a.t>t)continue;                         // a edição daqui é mais nova: fica e sobe depois
      if(!a||!!a.x!==!!r.apagado||(!r.apagado&&txt(a.d)!==txt(r.data)))mud.add(r.doc);
      l[r.id]=r.apagado?{x:1,t}:{d:r.data,t};}
    return mud;}
  function aEnviar(B){const o=[];for(const k in B.itens)for(const i in B.itens[k]){const a=B.itens[k][i];if(a.s)o.push({doc:k,id:i,data:a.x?null:a.d,apagado:!!a.x,t:a.t});}return o;}
  function enviado(B,l){l.forEach(r=>{const a=(B.itens[r.doc]||{})[r.id];if(a&&a.t===r.t)delete a.s;});}   // se mudou durante o envio, continua marcado

  /* envia só os lançamentos alterados. O banco recusa sozinho uma edição mais velha que a dele, então pode ir primeiro */
  async function envia(B,casa,api,H){const env=aEnviar(B);
    for(let i=0;i<env.length;i+=500){const l=env.slice(i,i+500);
      await api('/rest/v1/casa_itens?on_conflict=casa_id,doc,id',{method:'POST',headers:{...H,Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(l.map(r=>({casa_id:casa,...r})))});
      enviado(B,l);}
    return env.length;}
  /* baixa só o que mudou desde a última vez. A cada minuto volta 5 min, para cobrir quem gravou ao mesmo tempo */
  async function baixa(B,casa,api,H,volta=300000){const N=1000,F='casa_itens?select=doc,id,data,apagado,t,atualizado_em&casa_id=eq.'+casa,L=[];
    const desde=!B.ate?'':volta?'&atualizado_em=gte.'+encodeURIComponent(new Date(Date.parse(B.ate)-volta).toISOString()):'&atualizado_em=gt.'+encodeURIComponent(B.ate);
    for(let o=0;;o+=N){const l=await api('/rest/v1/'+F+desde+`&order=doc,id&limit=${N}&offset=${o}`,{headers:H})||[];L.push(...l);if(l.length<N)break;}
    return L;}
  async function rodada(B,casa,api,H){await envia(B,casa,api,H);return chegou(B,await baixa(B,casa,api,H));}
  return {partes,monta,nova,vivos,gravou,chegou,aEnviar,enviado,envia,baixa,rodada,txt};
})();
/* ============================================================
   Parte que roda para todos: descobre se a pessoa participa de uma casa.
   Sem casa, só o quadro em Ajustes é acrescentado.
   CASA: {id, inicio, eu, user, nomes:{m,v}, base}
   ============================================================ */
let CASA=lsGet('casa',null), CASA_LIGADA=false, casaCoberta=null, casaNomes=()=>{}, casaMembros=()=>{};
function casaSalvar(){lsSet('casa',CASA);}
const casaH=async()=>({Authorization:'Bearer '+await token()});
async function casaRpc(f,d={}){return api('/rest/v1/rpc/'+f,{method:'POST',headers:await casaH(),body:JSON.stringify(d)});}
const CASA_ERRO={codigo:'Esse código não vale. Confira as letras ou peça um código novo.',muitas_tentativas:'Foram muitas tentativas. Espere uma hora e tente de novo.',ja_tem_casa:'Você já participa de uma gestão conjunta.',completa:'A casa já está completa.',nome:'Escreva o seu nome.',sem_casa:'A gestão conjunta não foi encontrada.'};
const casaErro=e=>CASA_ERRO[e]||'Não deu certo agora. Verifique a internet e tente de novo.';
/* pergunta à nuvem de qual casa a pessoa participa (null = nenhuma) */
async function casaBuscar(){const l=await api('/rest/v1/casa_membros?select=casa_id,user_id,nome,ordem,casas(inicio,encerrada_em)',{headers:await casaH()})||[];
  const at=l.filter(x=>x.casas&&!x.casas.encerrada_em),eu=at.find(x=>x.user_id===AUTH.user_id);if(!eu)return null;
  const g=at.filter(x=>x.casa_id===eu.casa_id),nm=o=>(g.find(x=>x.ordem===o)||{}).nome||'';
  return {id:eu.casa_id,inicio:eu.casas.inicio,eu:eu.ordem===1?'m':'v',user:AUTH.user_id,nomes:{m:nm(1),v:nm(2)}};}
function casaAdotar(c){CASA=Object.assign({base:CasaSync.nova()},CASA&&CASA.id===c.id?CASA:{},c);casaSalvar();if(!CASA_LIGADA){CASA_LIGADA=true;ligarCasa();}casaNomes();}
function casaRedesenha(){hydrate();S=yr(ano);render();}
function casaSair(){CASA=null;lsSet('casa',null);lsSet('casaVisao','meu');location.reload();}
const casaPendente=()=>!!CASA&&CasaSync.aEnviar(CASA.base).length>0;
let casaIndo=null, casaT=null, casaViu=0, casaVolta=0, casaDeNovo=false, casaUso=Date.now();
pendeFora=casaPendente;
function casaRodar(){
  if(!syncOn()||!online())return Promise.resolve();
  if(casaIndo){casaDeNovo=true;return casaIndo;}
  if(!CASA&&casaViu&&Date.now()-casaViu<600000)return Promise.resolve();                   // quem usa sozinho: só de vez em quando
  casaIndo=casaPasso().finally(()=>{casaIndo=null;if(casaDeNovo){casaDeNovo=false;if(casaPendente())scheduleSync();}});
  return casaIndo;}
const casaDepois=()=>{clearTimeout(casaT);casaT=setTimeout(casaRodar,3000);};
async function casaPasso(){const tinha=!!CASA;
  try{const H=await casaH();
    /* 1. o que foi lançado aqui sobe primeiro, mesmo com uma janela aberta */
    if(CASA&&casaViu&&casaPendente()){try{await CasaSync.envia(CASA.base,CASA.id,api,H);}catch(e){casaViu=0;throw e;}finally{casaSalvar();}if(!casaPendente())setStatus('ok','Sincronizado');}
    /* 2. a casa ainda existe? quem faz parte? (ao abrir e a cada minuto; enquanto a outra pessoa não entra, sempre) */
    let nova=false,entrou=false;
    if(!CASA||!CASA.nomes.m||!CASA.nomes.v||Date.now()-casaViu>60000){
      const c=await casaBuscar();
      if(!c){casaViu=Date.now();if(tinha)await casaAcabou();return;}
      if(CASA&&ocupado()){casaDepois();return;}
      casaViu=Date.now();nova=!CASA||CASA.id!==c.id;entrou=!nova&&(CASA.nomes.m!==c.nomes.m||CASA.nomes.v!==c.nomes.v);casaAdotar(c);
      if(entrou)showBanner(`${CASA.nomes[c.eu==='m'?'v':'m']} entrou na gestão conjunta. Para ver, toque em "Finanças pessoais", no alto da tela.`);
      if(casaPendente()){await CasaSync.envia(CASA.base,CASA.id,api,H);casaSalvar();}}
    /* 3. o que a outra pessoa lançou. Só entra na tela se ninguém estiver no meio de uma edição */
    if(!nova&&!entrou&&ocupado()){casaDepois();return;}
    const larga=Date.now()-casaVolta>55000,B=CASA.base,l=await CasaSync.baixa(B,CASA.id,api,H,larga?300000:0);
    if(!nova&&ocupado()){if(l.length)casaDepois();if(entrou)casaRedesenha();return;}
    const mud=CasaSync.chegou(B,l);if(larga)casaVolta=Date.now();if(l.length)casaSalvar();
    if(casaPendente())scheduleSync();else if(!syncing)setStatus('ok','Sincronizado');
    if(mud.size||nova||entrou)casaRedesenha();
  }catch(e){if(e.status===401&&AUTH){AUTH.access_token=null;lsSet('auth',AUTH);}if(tinha)setStatus('err','Não sincronizou — salvo no aparelho');}}
{const o=sync;sync=async function(){await Promise.all([o(),casaRodar()]);};}
/* com o app aberto, procura novidades da outra pessoa a cada 5 segundos (20 se ninguém mexe há 2 minutos). A pergunta é bem pequena */
['pointerdown','keydown'].forEach(t=>addEventListener(t,()=>{casaUso=Date.now();},{passive:true,capture:true}));
let casaBate=0;setInterval(()=>{casaBate++;if(CASA&&CASA.nomes.m&&CASA.nomes.v&&casaViu&&!casaIndo&&document.visibilityState==='visible'&&!ocupado()&&(Date.now()-casaUso<120000||casaBate%4===0))casaRodar();},5000);
/* ---------- criar, convidar e entrar ---------- */
const casaMeses=()=>{const h=new Date(),n=[0,1,2].map(i=>new Date(h.getFullYear(),h.getMonth()+i,1));return n.map((d,i)=>`<option value="${monthKey(d.getFullYear(),d.getMonth())}" ${i===(h.getDate()>5?1:0)?'selected':''}>${MESL[d.getMonth()]} de ${d.getFullYear()}</option>`).join('');};
const casaTopo=(t,s)=>`<div class="sj-top"><div><h2>${t}</h2>${s?`<div class="note">${s}</div>`:''}</div><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>`;
function casaJanela(){
  const n=(settings().nome||'').trim(),{w,fim}=janelaBase(`<form class="modal modal-lista modal-edit" role="dialog" aria-modal="true" aria-label="Gestão conjunta" novalidate>${casaTopo('Gestão conjunta','Para cuidar do dinheiro com outra pessoa. Cada um usa o próprio login.')}
    <div class="cs-ops"><label class="cs-op2"><input type="radio" name="cvm" value="criar" checked><span><b>Criar a casa</b><small>Você recebe um código para convidar</small></span></label><label class="cs-op2"><input type="radio" name="cvm" value="entrar"><span><b>Entrar com um código</b><small>A outra pessoa já criou a casa</small></span></label></div>
    <div class="ed-grid"><label class="ed-full">Seu primeiro nome<input class="field" id="cvNome" maxlength="30" autocomplete="given-name" value="${esc(n.split(' ')[0]||'')}"></label>
    <div class="ed-full ed-lab" id="cvIniBox">Começa em${selApp(`<select class="field" id="cvIni">${casaMeses()}</select>`)}</div><label class="ed-full" id="cvCodBox" hidden>Código<input class="field" id="cvCod" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="12" placeholder="Ex.: ABCD-2345"></label></div>
    <div class="note">Os meses de antes continuam só seus. Do mês escolhido em diante, vocês dois veem os lançamentos um do outro.</div><div class="note neg" id="cvMsg" role="status"></div>
    <div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Cancelar</button><button type="submit" class="btn">Criar</button></div></form>`,noCelular()?'unica':'');
  const q=i=>w.querySelector('#'+i),modo=()=>w.querySelector('[name=cvm]:checked').value,bt=w.querySelector('[type=submit]');
  w.addEventListener('change',e=>{if(e.target.name!=='cvm')return;const c=modo()==='criar';q('cvIniBox').hidden=!c;q('cvCodBox').hidden=c;bt.textContent=c?'Criar':'Entrar';});
  w.querySelector('form').addEventListener('submit',async e=>{e.preventDefault();const nm=q('cvNome').value.trim(),c=modo()==='criar';if(!nm){avisoCampo(q('cvNome'),'Escreva o seu nome.');return;}
    if(!c&&q('cvCod').value.replace(/[^a-z0-9]/gi,'').length!==8){avisoCampo(q('cvCod'),'O código tem 8 letras e números.');return;}
    bt.disabled=true;q('cvMsg').textContent='';
    try{const r=await (c?casaRpc('casa_criar',{p_nome:nm,p_inicio:q('cvIni').value}):casaRpc('casa_entrar',{p_codigo:q('cvCod').value,p_nome:nm}));
      if(r.erro){q('cvMsg').textContent=casaErro(r.erro);bt.disabled=false;return;}
      const k=await casaBuscar();casaAdotar(k);await CasaSync.rodada(CASA.base,CASA.id,api,await casaH());casaSalvar();fim();
      casaBancos(()=>{if(c)casaCodigo(r);else showBanner(`Pronto! Você entrou na gestão conjunta. Em Ajustes, escolha "Finanças conjuntas".`);});
    }catch(x){q('cvMsg').textContent=casaErro();bt.disabled=false;}});}
function casaCodigo(r){const cod=r.codigo.slice(0,4)+'-'+r.codigo.slice(4),txt=`Entre na nossa gestão conjunta no Meu Bolso: Ajustes > Gestão conjunta > Entrar com um código. Código: ${cod} (vale por 48 horas).`;
  const {w}=janelaBase(`<div class="modal modal-lista" role="dialog" aria-modal="true" aria-label="Código do convite">${casaTopo('Código do convite')}<span class="cs-cod">${cod}</span><div class="note">Vale por 48 horas, para uma pessoa só. Ela entra com o próprio login e toca em Ajustes, Gestão conjunta, "Entrar com um código".</div>
   <div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Fechar</button><button type="button" class="btn" id="cvEnv">Enviar código</button></div></div>`,'unica');
  w.querySelector('#cvEnv').addEventListener('click',()=>{if(navigator.share)navigator.share({text:txt}).catch(()=>{});else navigator.clipboard.writeText(txt).then(()=>showBanner('Convite copiado.'),()=>{});});}
async function casaConvite(){try{const r=await casaRpc('casa_convidar');if(r.erro)showBanner(casaErro(r.erro),true);else casaCodigo(r);}catch(e){showBanner(casaErro(),true);}}
/* ao entrar, cada um diz de quem é cada banco; depois os dados do mês de início em diante passam para a casa */
function casaBancos(depois){const a=+CASA.inicio.slice(1,5),c=(DOCS[cfgKey(a)]||DOCS[cfgKey(a-1)]||{data:{}}).data,bs=c.bancos||[],ok=d=>{casaSemear(d);casaRedesenha();scheduleSync();depois();};
  if(!bs.length){ok({});return;}
  const {w,fim}=janelaBase(`<form class="modal modal-lista modal-edit" role="dialog" aria-modal="true" aria-label="Seus bancos" novalidate>${casaTopo('De quem é cada banco?','Os da sua aba Patrimônio')}<div class="ed-grid">${bs.map((b,i)=>`<div class="ed-full ed-lab">${esc(b)}${selApp(`<select class="field" data-b="${i}"><option value="eu">Só meu</option><option value="conj">Conta conjunta, dos dois</option><option value="nao">Não levar para a casa</option></select>`)}</div>`).join('')}</div><div class="note">Se a outra pessoa já levou a conta conjunta, escolha "Não levar" aqui, para o saldo não contar duas vezes.</div><div class="modal-bt um"><button type="submit" class="btn">Continuar</button></div></form>`,'unica');
  let foi=false;const vai=()=>{if(foi)return;foi=true;const d={};w.querySelectorAll('[data-b]').forEach(s=>{d[bs[+s.dataset.b]]=s.value==='eu'?CASA.eu:s.value;});fim();ok(d);};
  w.querySelector('form').addEventListener('submit',e=>{e.preventDefault();vai();});w.addEventListener('click',e=>{if(e.target===w||e.target.closest('[data-r]'))vai();});}
function casaSemear(donos){const EU=CASA.eu,B=CASA.base,ini=+CASA.inicio.slice(1,5),t=Date.now(),cp=v=>JSON.parse(JSON.stringify(v)),D={};
  for(const k in DOCS)if(casaCoberta(k))D[k]=cp(DOCS[k].data);
  if(!D[cfgKey(ini)]){const p=(DOCS[cfgKey(ini-1)]||{}).data;if(p)D[cfgKey(ini)]={meta:p.meta,plan:p.plan,bancos:cp(p.bancos||[]),patrimonio:{}};}
  const troca={};
  for(const k in D){const p=parseKey(k),d=D[k];
    if(p.cartoes)(d.lista||[]).forEach(x=>{x.dono=x.dono||EU;});else if(p.metas)(d.lista||[]).forEach(x=>{x.dono=EU;});
    else if(p.cc)(d.compras||[]).forEach(x=>{x.autor=EU;});
    else if(p.cfg){const ja=CasaSync.vivos(B,k),nb=Object.keys(ja).filter(i=>i.startsWith('b:')).length;d.donos={};
      (d.bancos||[]).forEach(b=>{if(donos[b]==='nao')delete (d.patrimonio||{})[b];});d.bancos=(d.bancos||[]).filter(b=>donos[b]!=='nao').map(b=>{const n=('b:'+b) in ja?(troca[b]=troca[b]||`${b} (${donos[b]==='conj'?'conjunta':CASA.nomes[EU]})`):b;if(n!==b&&(d.patrimonio||{})[b]){d.patrimonio[n]=d.patrimonio[b];delete d.patrimonio[b];}d.donos[n]=donos[b]||EU;return n;});
      const o=CasaSync.partes(k,d);d.bancos.forEach((b,i)=>{o['b:'+b]=nb+i;});if(nb)for(const i in o)if(i==='meta'||i.startsWith('p:'))delete o[i];D[k]=o;}
    else (d.items||[]).forEach(x=>{x.autor=EU;x.conta=x.conta||EU;});
    const o=p.cfg?D[k]:CasaSync.partes(k,d),l=B.itens[k]||(B.itens[k]={});for(const i in o)if(!l[i])l[i]={d:o[i],t,s:1};}
  casaSalvar();}
/* ---------- encerrar ---------- */
function casaDevolver(){const EU=CASA.eu,t=Date.now();for(const k in CASA.base.itens){if(!casaCoberta(k))continue;const p=parseKey(k),d=CasaSync.monta(k,CasaSync.vivos(CASA.base,k)),meu=l=>l.filter(x=>x.autor===EU).map(({autor,conta,...x})=>x);let n;
    if(p.cartoes)n={lista:d.lista.filter(x=>x.dono===EU)};else if(p.metas)n={lista:d.lista.filter(x=>x.dono===EU)};
    else if(p.cfg){const b=d.bancos.filter(x=>(d.donos||{})[x]===EU);const fs=` (${CASA.nomes[EU]})`,ls=x=>x.endsWith(fs)&&!b.includes(x.slice(0,-fs.length))?x.slice(0,-fs.length):x;n={meta:d.meta,plan:d.plan,bancos:b.map(ls),patrimonio:Object.fromEntries(b.filter(x=>d.patrimonio[x]).map(x=>[ls(x),d.patrimonio[x]]))};}
    else if(p.cc){const c=meu(d.compras),f={};c.forEach(x=>{if(d.faturas[x.cartao]){const {conta,...r}=d.faturas[x.cartao];f[x.cartao]=r;}});n={ano:d.ano,mes:d.mes,compras:c,faturas:f};}
    else n={ano:d.ano,mes:d.mes,items:meu(d.items).filter(x=>x.tipo!=='Entre contas')};
    DOCS[k]={data:n,t,dirty:true};}saveDocs();}
const casaFimTxt=(t,s,b)=>`<div class="modal modal-lista" role="alertdialog" aria-modal="true" aria-label="${t}"><h2>${t}</h2><p>${s}</p><label class="ed-chk"><input type="checkbox" id="cvLeva" checked> <span>Trazer os meus lançamentos da casa para as minhas finanças</span></label><div class="note">Desmarque se foi só um teste: as suas finanças voltam a ser como eram antes da casa. O que era "Dos dois" fica só no arquivo do histórico.</div><button type="button" class="btn ghost" id="cvArq">Baixar o histórico da casa</button><div class="modal-bt ${b?'':'um'}">${b?'<button type="button" class="btn cancela" data-r="0">Cancelar</button>':''}<button type="button" class="btn ${b?'perigo':''}" id="cvFim">${b?'Encerrar':'Continuar'}</button></div></div>`;
function casaEncerrar(){const {w,fim}=janelaBase(casaFimTxt('Encerrar a gestão conjunta?','As finanças conjuntas param para vocês dois, e ninguém mais lança nelas. Isso não pode ser desfeito.',true),'unica');
  w.querySelector('#cvArq').onclick=()=>exportar();w.querySelector('#cvFim').onclick=async()=>{const leva=w.querySelector('#cvLeva').checked,b=w.querySelector('#cvFim');b.disabled=true;
    try{await CasaSync.rodada(CASA.base,CASA.id,api,await casaH());const r=await casaRpc('casa_encerrar');if(r.erro&&r.erro!=='sem_casa')throw 0;if(leva)casaDevolver();fim();casaSair();}catch(e){b.disabled=false;showBanner(casaErro(),true);}};}
let casaAvisou=false;
async function casaAcabou(){if(casaAvisou)return;casaAvisou=true;try{await CasaSync.rodada(CASA.base,CASA.id,api,await casaH());}catch(e){}
  const {w,fim}=janelaBase(casaFimTxt('A gestão conjunta foi encerrada','A outra pessoa encerrou a casa. Seus dados pessoais continuam aqui.',false),'unica');
  w.querySelector('#cvArq').onclick=()=>exportar();w.querySelector('#cvFim').onclick=()=>{if(w.querySelector('#cvLeva').checked)casaDevolver();fim();casaSair();};}
/* ---------- sair da conta: nada da casa fica para trás ---------- */
{const o=sair;sair=async function(forcar){
  if(CASA&&!forcar&&casaPendente()){try{await sync();}catch(e){}
    if(casaPendente()){const b=document.getElementById('confSair');if(b)b.innerHTML='<div>Alguns lançamentos da casa ainda não foram para a nuvem (sem internet?). Se sair agora, eles se perdem.</div><div class="chips" style="margin-top:8px"><button class="btn" data-act="sairSim">Tentar de novo</button><button class="btn danger" data-act="sairForce">Sair mesmo assim</button><button class="btn cancela" data-act="sairNao">Cancelar</button></div>';return;}}
  await o(forcar);casaViu=0;if(!AUTH&&CASA)casaSair();};}
{const o=depoisDoLogin;depoisDoLogin=async function(j){casaViu=0;await o(j);if(CASA&&CASA.user!==AUTH.user_id)casaSair();};}
/* ---------- Ajustes de quem usa sozinho ---------- */
{const o=viewAjustes;viewAjustes=()=>CASA_LIGADA||PREVIEW?o():o().replace('</section>','</section><section class="card"><h2>Gestão conjunta</h2><div class="note">Para quem cuida do dinheiro com outra pessoa. Cada um usa o próprio login.</div><div><button type="button" class="btn ghost" id="csCriar">Criar ou entrar com código</button></div></section>');}
document.addEventListener('click',e=>{if(e.target.id==='csCriar'){if(!online()){showBanner('Conecte à internet para criar ou entrar em uma casa.',true);return;}casaJanela();}});
if(TESTE)addEventListener('load',()=>{const d=document.createElement('div');d.textContent='VERSÃO DE TESTE';d.style.cssText='position:fixed;left:50%;top:0;transform:translateX(-50%);z-index:999;background:#b45309;color:#fff;font:700 10px/1 sans-serif;padding:3px 10px;border-radius:0 0 8px 8px;pointer-events:none';document.body.appendChild(d);});
/* ---------- camada da casa: só é ligada para quem participa de uma gestão conjunta ----------
   'm' = quem criou a casa; 'v' = quem entrou com o código */
/* saldo sempre à vista: ao rolar, ele fica preso embaixo do topo e mostra quanto mudou (para todos: sozinho, pessoais e conjuntas) */
let ULT=null, DIF=0, DT=0;
function saldoPreso(v,rot){let f=document.getElementById('csFix');if(!f){f=document.createElement('div');f.id='csFix';f.setAttribute('aria-live','polite');document.getElementById('topo').appendChild(f);addEventListener('scroll',verPreso,{passive:true});addEventListener('resize',verPreso);}
  const ch=rot+ano+'-'+cur;if(ULT&&ULT.ch===ch&&Math.abs(ULT.v-v)>0.004){DIF=Math.round((v-ULT.v)*100)/100;clearTimeout(DT);DT=setTimeout(()=>{DIF=0;const d=f.querySelector('.cs-dif');if(d)d.remove();},3500);}else if(!ULT||ULT.ch!==ch)DIF=0;ULT={ch,v};
  f.innerHTML=`<span>${rot}</span><b class="${v<0?'neg':''}">${brl(v)}</b>${DIF?`<em class="cs-dif ${DIF<0?'men':'mai'}">${DIF<0?'−':'+'} ${brl(Math.abs(DIF))}</em>`:''}`;verPreso();}
function verPreso(){const f=document.getElementById('csFix'),k=document.querySelector('.kpi-saldo .v');if(f)f.classList.toggle('on',!!k&&tab==='mes'&&noCelular()&&k.getBoundingClientRect().bottom<document.getElementById('topo').getBoundingClientRect().bottom+4);}
/* sozinho, ou em um mês de antes da gestão conjunta: prende o mesmo valor que está no alto da tela */
function presoDoTopo(){const k=document.querySelector('#view .kpi-saldo');if(pendingRender||tab!=='mes'||!k){verPreso();return;}
  saldoPreso(saldoMes(cur).saldo,k.querySelector('.l').textContent);}
{const o=render;render=function(){o();if(!CASA_LIGADA)presoDoTopo();};}
function ligarCasa(){
const EU=CASA.eu, OUTRO=EU==='m'?'v':'m', DE=n=>(/a$/i.test(n)?'da ':'do ')+n;
const PES={m:{n:'',c:'#2563eb'},v:{n:'',c:'#c0267a'}}, CTS=[['conj','Conta conjunta'],['m',''],['v','']];
const nomes=()=>{PES.m.n=CASA.nomes.m||'Convidado';PES.v.n=CASA.nomes.v||'Convidado';CTS[1][1]='Conta '+DE(PES.m.n);CTS[2][1]='Conta '+DE(PES.v.n);};nomes();
const juntos=()=>!!(CASA.nomes.m&&CASA.nomes.v), INI=CASA.inicio, INIA=+INI.slice(1,5), antes=(y,m)=>monthKey(y,m)<INI;
const coberta=k=>{const p=parseKey(k);return !!p&&!p.settings&&(p.cartoes||p.metas?true:p.cfg?p.y>=INIA:k.slice(0,8)>=INI);};
const B=()=>CASA.base;
const ctN=id=>esc((CTS.find(c=>c[0]===id)||CTS[0])[1]), av=k=>`<i class="cs-av" style="--p:${(PES[k]||PES.m).c}" title="${esc((PES[k]||PES.m).n)}">${esc((PES[k]||PES.m).n[0].toUpperCase())}</i>`;
const quemI=k=>k==='casa'?ctI('casa'):av(k), quemN=k=>k==='casa'?'Dos dois':esc((PES[k]||PES.m).n);
const ICO_TROCA=svgN('<path d="M7 4L3.500 7.500 7 11M3.500 7.500H17M17 13l3.500 3.500L17 20M20.500 16.500H7"/>'.replace(/\.500/g,'.5'));
const ctI=id=>id==='conj'||id==='casa'?`<i class="cs-av cs-dois">${av('m')}${av('v')}</i>`:av(id);
const ICO_EU=svgN('<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20c.6-4 3.7-6 7.5-6s6.9 2 7.5 6"/>'), ICO_NOS=svgN('<circle cx="9" cy="8" r="3.4"/><path d="M2.5 19.5c.5-3.6 3-5.5 6.5-5.5s6 1.9 6.5 5.5M15.5 4.9a3.4 3.4 0 0 1 0 6.2M18 14.5c2 .8 3.2 2.5 3.5 5"/>');
let CT='conj', AUT=EU, VER='', ESCOLHA=lsGet('casaVisao','meu'), VISAO=ESCOLHA;
const escolheVisao=()=>{VISAO=!juntos()||((tab==='mes'||tab==='cartoes')&&antes(ano,cur))||((tab==='ano'||tab==='pat'||(tab==='metas'&&METAV==='ano'))&&ano<INIA)?'meu':ESCOLHA;};
/* quanto entrou e saiu de cada conta em um mês */
function movMes(y,m){const Yy=Y[y],s={conj:0,m:0,v:0};if(!Yy)return s;Yy.months[m].forEach(x=>{if(!x.pago||x.tipo.startsWith('Vale'))return;const v=+x.valor||0;
  if(x.tipo==='Entre contas'){if(x.de!=='conj'&&x.de in s)s[x.de]-=v;if(x.para!=='conj'&&x.para in s)s[x.para]+=v;}
  else if(x.conta!=='conj'&&x.conta in s)s[x.conta]+=x.tipo==='Despesa'||x.tipo==='Investimento'?-v:v;});
  const c=Yy.cc[m];for(const id in c.faturas){const f=c.faturas[id];if(f.pago&&(f.conta==='m'||f.conta==='v'))s[f.conta]-=c.compras.filter(x=>x.cartao===id&&!x.sep).reduce((a,x)=>a+(+x.valor||0)-guardado(x),0);}
  s.conj=saldoMes(m,Yy).saldo-s.m-s.v;return s;}
/* saldo de cada conta: o que havia no começo, mais a sobra dos meses anteriores, mais o mês aberto */
function saldosContas(y=ano,m=cur){const i=((Y[INIA]||{}).config||{}).iniciais||{},s={conj:+i.conj||0,m:+i.m||0,v:+i.v||0};
  let a=INIA,b=+INI.slice(6)-1;while(a<y||(a===y&&b<=m)){const k=movMes(a,b);for(const c in s)s[c]+=k[c];if(++b>11){b=0;a++;}}
  for(const c in s)s[c]=Math.round(s[c]*100)/100;return s;}
const vemDeAntes=()=>saldosContas(cur?ano:ano-1,cur?cur-1:11);
/* "Copiar fixos": mantém a pessoa e a conta. Dois fixos com o mesmo nome (o "Salário" de cada um) são copiados os dois */
function copiarFixos(){const meu=VISAO==='meu',ch=x=>x.desc.toLowerCase()+'|'+x.autor+'|'+x.tipo,ja=new Set(S.months[cur].map(ch));let n=0,q=0;
  prevMonth().filter(x=>x.tipo!=='Entre contas'&&ehFixo(x)&&(!meu||x.autor===EU)).forEach(x=>{const desc=x.desc.replace(/(\d+)\/(\d+)/,(s,p,t)=>+p<+t?`${+p+1}/${t}`:s);if(/(\d+)\/(\d+)/.test(x.desc)&&desc===x.desc)return;
    const d=diaDe(x),it={id:uid(),desc,cat:x.cat,tipo:x.tipo,valor:x.valor,pago:false,fixo:true,autor:x.autor,conta:x.conta||x.autor};if(ja.has(ch(it)))return;ja.add(ch(it));
    if(x.meta&&metaDe(x.meta)&&!metaDe(x.meta).concluida)it.meta=x.meta;if(d)it.data=isoDe(ano,cur,Math.min(d,diasNoMes(ano,cur)));S.months[cur].push(it);n++;});
  const jc=new Set(S.cc[cur].compras.map(x=>x.cartao+'|'+x.desc.toLowerCase()));
  assinPrev().filter(x=>!meu||x.autor===EU).forEach(x=>{const c=x.cartao+'|'+x.desc.toLowerCase();if(jc.has(c)||!CARTOES.some(k=>k.id===x.cartao))return;jc.add(c);
    S.cc[cur].compras.push({id:uid(),grupo:uid(),cartao:x.cartao,data:maisUmMes(x.data),desc:x.desc,cat:x.cat,valor:x.valor,parcela:1,total:1,terceiro:!!x.terceiro,quem:x.terceiro?(x.quem||''):'',recebido:false,assin:true,autor:x.autor,...(x.terceiro&&x.rv!=null?{rv:x.rv}:{})});q++;});
  if(n)touch(monthKey(ano,cur));if(q)touch(ccKey(ano,cur));render();
  showBanner(n||q?`Copiado de ${cur>0?MESL[cur-1]:'Dezembro'}: ${[n?`${n} ${n===1?'conta fixa':'contas fixas'}`:'',q?`${q} ${q===1?'assinatura':'assinaturas'} do cartão`:''].filter(Boolean).join(' e ')}.`:'Nada novo para copiar: os fixos e as assinaturas já estão neste mês.');}
/* marcar a fatura como paga pergunta de qual conta saiu (a conjunta já vem escolhida) */
function pagarFatura(id){const k=CARTOES.find(z=>z.id===id),f=S.cc[cur].faturas,fx=faturasDoMes(S,cur).find(z=>z.id===id)||{},tot=fx.total||0,cx=fx.sep||0;
  const {w,fim}=janelaBase(`<form class="modal modal-lista modal-edit" role="dialog" aria-modal="true" aria-labelledby="pfT"><div class="sj-top"><div><h2 id="pfT">Fatura paga</h2><div class="note">${esc(k?k.nome:'Cartão')} · ${brl(tot)}${cx?`<br>${brl(cx)} já separados · ${brl(cents(tot-cx))} ${tot-cx>0.004?'saem da conta agora':'a tirar da conta'}`:''}</div></div><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
   <div class="ed-grid">${contaSel('pfC','conj').replace('Sai de qual conta?','De qual conta saiu?')}</div><div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Cancelar</button><button type="submit" class="btn">Marcar como paga</button></div></form>`,'unica');
  w.querySelector('form').addEventListener('submit',e=>{e.preventDefault();f[id]=Object.assign({},f[id],{pago:true,conta:w.querySelector('#pfC').value});touch(ccKey(ano,cur));fim();render();});}
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('#view [data-act]');if(!a||antes(ano,cur))return;const t=a.dataset.act;
  if(t==='copiar'){e.stopPropagation();copiarFixos();}
  else if(t==='fatpago'&&!(S.cc[cur].faturas[a.dataset.card]||{}).pago){e.stopPropagation();pagarFatura(a.dataset.card);}
  else if(t==='importar'){e.stopPropagation();showBanner('Importar um backup só funciona fora da gestão conjunta, para não misturar os dados de vocês dois.',true);}},true);
/* De quem é o lançamento. Nas pessoais, é sempre do dono da conta (nem pergunta).
   Nas conjuntas: gasto que sai da conta conjunta ou do cartão já vem "Dos dois"; o nome escrito ou a conta pessoal mudam a sugestão. */
const rotQuem=t=>t==='Renda'?'De quem é esta renda?':t==='Investimento'?'Quem investiu?':t==='Reembolso'?'De quem é?':'De quem é este gasto?';
const limpo=t=>(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const nome=d=>{const p=limpo(d).split(/[^a-z]+/),tem=k=>p.includes(limpo(PES[k].n).split(/[^a-z]+/)[0]),v=tem('v'),m=tem('m');return v!==m?(v?'v':'m'):'';};
const eVale=t=>(t||'').startsWith('Vale');   // o vale é sempre de uma pessoa
const sugere=(tipo,conta,desc)=>VISAO==='meu'?EU:nome(desc)||(conta!=='conj'?conta:eVale(tipo)?EU:'casa');
let MAO=false;
function deQuem(w,tipo,desc,card){if(VISAO==='meu'){AUT=EU;return;}
  const T=()=>{const t=w.querySelector(tipo);return (t&&t.value)||'Despesa';}, d=w.querySelector(desc), dois=w.querySelector('.cs-l2'), seg=w.querySelector('.cs-seg'), q=w.querySelector('.cs-quem>span'),
  marca=quis=>{const i=w.querySelector(`[name=csq][value=${AUT}]`);if(i)i.checked=true;const nv=AUT==='casa'?'conj':AUT;if(quis&&T()==='Renda'&&CT!==nv&&(AUT==='casa'||CT!=='conj')){CT=nv;const o=w.querySelector('.onde .cp-txt'),c=w.querySelector('#csCt');if(o)o.innerHTML=ondeRot('');if(c)c.value=CT;}},
  ve=()=>{const t=T();q.textContent=rotQuem(t);dois.hidden=eVale(t);seg.classList.toggle('cs-3',!eVale(t));if(!MAO||(AUT==='casa'&&eVale(t))){MAO=false;AUT=sugere(t,card?'conj':CT,d&&d.value);}marca();};
  w.addEventListener('change',e=>{if(e.target.name==='csq'){MAO=true;AUT=e.target.value;marca(true);}else if('#'+e.target.id===tipo||e.target.id==='nOnde'||e.target.id==='csCt')setTimeout(()=>{if(w.isConnected)ve();},0);},true);
  if(d)d.addEventListener('input',()=>{if(!MAO)ve();});ve();}
/* tudo o que é salvo ganha de quem é e de qual conta; o que é da casa vai para a base da casa */
let VOZ=[];
function carimba(l,cc){l.forEach(x=>{if(x.autor&&(cc||x.conta))return;const i=VOZ.findIndex(z=>z.desc===x.desc&&(cc||Math.abs(z.valor-x.valor)<.005)),z=i<0?null:VOZ[i],jan=document.querySelector('.onde,#csCt'),ct=z?z.conta:jan?CT:VISAO==='meu'?EU:'conj';
  if(!cc&&!x.conta)x.conta=x.tipo==='Renda'&&ct==='conj'&&!jan&&!z?(nome(x.desc)||EU):ct;
  if(!x.autor)x.autor=z?z.autor:document.querySelector('.cs-quem')?AUT:sugere(cc?'Despesa':x.tipo,cc?'conj':x.conta,x.desc);});}
{const o=touch;touch=function(k){const p=parseKey(k);if(!coberta(k))return o(k);
  let d;if(p.cartoes){CARTOES.forEach(c=>{if(!c.dono)c.dono=window.CDONO||EU;});d={lista:CARTOES};}
  else if(p.metas){METAS.forEach(z=>{if(!z.dono)z.dono=MDONO;});d={lista:METAS};}
  else if(p.cfg){const c=yr(p.y).config;c.donos=c.donos||{};c.bancos.forEach(b=>{if(!c.donos[b])c.donos[b]=donoB(b,p.y);});d=c;}
  else if(p.cc){const c=yr(p.y).cc[p.m];carimba(c.compras,true);d={compras:c.compras,faturas:c.faturas};}
  else{carimba(yr(p.y).months[p.m]);d={items:yr(p.y).months[p.m]};}
  CasaSync.gravou(B(),k,d);casaSalvar();scheduleSync();};}
/* os anos na memória: os meses da casa vêm da base da casa; os de antes, dos seus dados pessoais */
{const o=hydrate;hydrate=function(){const D=DOCS,N={};for(const k in D)if(!coberta(k))N[k]=D[k];const cf={};
  for(const k in B().itens){if(!coberta(k))continue;const d=CasaSync.monta(k,CasaSync.vivos(B(),k));N[k]={data:d};const p=parseKey(k);if(p.cfg)cf[p.y]=d;}
  DOCS=N;try{o();}finally{DOCS=D;}
  for(const y in Y){Y[y].config.donos=(cf[y]||{}).donos||{};Y[y].config.iniciais=(cf[y]||{}).iniciais||{};
    Y[y].months.forEach((l,m)=>{if(antes(+y,m))l.forEach(x=>{x.autor=x.autor||EU;x.conta=x.conta||EU;});});
    Y[y].cc.forEach((c,m)=>{if(antes(+y,m))c.compras.forEach(x=>{x.autor=x.autor||EU;});});}
  CARTOES.forEach(c=>{c.dono=c.dono||EU;});};}
{const o=hasData;hasData=()=>o()||Object.keys(B().itens).length>0;}
const contas=k=>antes(ano,cur)&&tab==='mes'?CTS.filter(c=>c[0]===EU):VISAO==='meu'?CTS.filter(c=>c[0]===EU||c[0]==='conj'||c[0]===k):CTS;
/* escolha de conta ou cartão na mesma lista */
ondeRot=function(id){const k=CARTOES.find(z=>z.id===id);if(k){const [,,a,b]=corCartao(k);return `<span class="onde-op"><i style="--c1:${a};--c2:${b}"></i>${esc(k.nome)}${VISAO==='meu'?'':` · ${esc(PES[k.dono||EU].n)}`}</span>`;}
  return `<span class="onde-op cs-op">${ctI(id||CT)}${ctN(id||CT)}</span>`;};
{const o=cpMontar;cpMontar=function(box){if(box.dataset.kind!=='onde')return o(box);const at=box.querySelector('input[type=hidden]').value||CT,t=document.querySelector('#nTipo'),so=t&&t.value&&t.value!=='Despesa';
  box.querySelector('.cp-menu').innerHTML=`<div class="cp-lista">${contas().map(c=>c[0]).concat(so?[]:CARTOES.filter(k=>VISAO!=='meu'||(k.dono||EU)===EU).map(k=>k.id)).map(c=>`<button type="button" class="cp-opt ${c===at?'on':''}" role="option" aria-selected="${c===at}" data-cp="${esc(c)}">${ondeRot(c)}<span class="cp-ck">${c===at?ICO_OK:''}</span></button>`).join('')}</div>`;};}
document.addEventListener('change',e=>{if(e.target.id==='nOnde'&&CTS.some(c=>c[0]===e.target.value)){CT=e.target.value;e.target.value='';}},true);
const quemSel=(k,n)=>VISAO==='meu'?'':`<div class="ed-full ed-lab cs-quem"><span>${n}</span><div class="cs-seg cs-3" role="radiogroup" aria-label="${n}">${['casa','m','v'].map(p=>`<label ${p==='casa'?'class="cs-l2"':''}><input type="radio" name="csq" value="${p}" ${p===k?'checked':''}><span>${quemI(p)}${quemN(p)}</span></label>`).join('')}</div></div>`;
{const o=montaJanela;montaJanela=function(card,troca){if(!troca){CT=VISAO==='meu'?EU:'conj';AUT=EU;MAO=false;}o(card,troca);const w=[...document.querySelectorAll('.modal-fundo')].pop(),on=w.querySelector('.onde');
  const pv=w.querySelector('#ncPrev');(pv||w.querySelector('#nInfo')||on).insertAdjacentHTML('afterend',quemSel(AUT,'Quem?'));
  deQuem(w,'#nTipo',w.querySelector('#nDesc')?'#nDesc':'#ncDesc',card);
  w.addEventListener('change',e=>{if(e.target.id==='nTipo'){on.querySelector('.cp-btn').disabled=false;w.querySelector('#nInfo').hidden=true;
    if(e.target.value==='Renda'&&CT==='conj'){CT=nome((w.querySelector('#nDesc')||{}).value)||EU;on.querySelector('.cp-txt').innerHTML=ondeRot('');}}});};}
{const o=janelaEditar;janelaEditar=function(i){const it=S.months[cur][i];if(it.tipo==='Entre contas')return janelaEntre(it.de,it);o(i);const w=[...document.querySelectorAll('.modal-fundo')].pop();
  w.querySelector('.ed-grid').insertAdjacentHTML('afterbegin',`<div class="ed-full ed-lab">Conta${selApp(`<select class="field" id="csConta">${contas(it.conta).map(c=>`<option value="${c[0]}" ${c[0]===it.conta?'selected':''}>${c[1]}</option>`).join('')}</select>`)}</div>${quemSel(it.autor,rotQuem(it.tipo))}`);
  if(VISAO!=='meu'){const tp=w.querySelector('#eTipo'),aj=()=>{const g=!eVale(tp.value),dd=w.querySelector('.cs-l2'),q=w.querySelector('.cs-quem>span');q.textContent=rotQuem(tp.value);dd.hidden=!g;w.querySelector('.cs-seg').classList.toggle('cs-3',g);if(!g&&w.querySelector('[name=csq]:checked')?.value==='casa')w.querySelector(`[name=csq][value=${EU}]`).checked=true;};tp.addEventListener('change',aj);w.addEventListener('change',e=>{if(e.target===tp)aj();},true);aj();}
  w.querySelector('form').addEventListener('submit',()=>{it.conta=w.querySelector('#csConta').value;const q=w.querySelector('[name=csq]:checked');if(q)it.autor=q.value;},true);};}
{const o=janelaEditarCompra;janelaEditarCompra=function(id){o(id);if(VISAO==='meu')return;const x=S.cc[cur].compras.find(z=>z.id===id),w=[...document.querySelectorAll('.modal-fundo')].pop();if(!x||!w)return;w.querySelector('.ed-grid').insertAdjacentHTML('afterbegin',quemSel(x.autor,'De quem é este gasto?'));w.querySelector('form').addEventListener('submit',()=>{const v=w.querySelector('[name=csq]:checked').value;for(const y in Y)Y[y].cc.forEach(c=>c.compras.forEach(z=>{if(z.id===id||(x.grupo&&z.grupo===x.grupo))z.autor=v;}));},true);};}
/* dinheiro que só muda de lugar: não é renda nem gasto */
function janelaEntre(de,it){const s=saldosContas(),op=v=>CTS.map(c=>`<option value="${c[0]}" ${c[0]===v?'selected':''}>${c[1]}</option>`).join('');
  const {w,fim,q}=janelaBase(`<form class="modal modal-lista modal-edit" role="dialog" aria-modal="true" aria-labelledby="etT" novalidate><div class="sj-top"><div><h2 id="etT">Passar entre contas</h2><div class="note">Não conta como renda nem como gasto</div></div><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
   <div class="ed-grid"><label class="ed-full">Sai de${selApp(`<select class="field" id="etDe">${op(de)}</select>`)}</label><label class="ed-full">Vai para${selApp(`<select class="field" id="etPara">${op(it?it.para:'conj')}</select>`)}</label>
   <label>Valor (R$)<input class="field" id="etVal" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${it?fmtMoeda(it.valor):''}"></label><label>Data<input class="field" type="date" id="etData" value="${it?it.data:isoDe(ano,cur,diaPadrao())}" min="${limMes().min}" max="${limMes().max}"></label>
   <button type="button" class="chip ed-full mt-usar" id="etSug"></button></div>
   <div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Cancelar</button><button type="submit" class="btn">${it?'Salvar':'Passar'}</button></div></form>`,'unica');
  const sug=()=>{const v=s[q('etDe').value];q('etSug').hidden=!!it||!(v>0);q('etSug').textContent=`Usar tudo o que há nela: ${brl(v)}`;};q('etDe').addEventListener('change',sug);sug();q('etSug').onclick=()=>{q('etVal').value=fmtMoeda(s[q('etDe').value]);};
  w.querySelector('form').addEventListener('submit',e=>{e.preventDefault();const v=parseBR(q('etVal').value),a=q('etDe').value,b=q('etPara').value;
   if(!(v>0)){avisoCampo(q('etVal'),'Digite um valor maior que zero.');return;}if(a===b){avisoCampo(q('etVal'),'Escolha duas contas diferentes.');return;}
   const d={data:q('etData').value,desc:b==='conj'?'Envio para a conta conjunta':'Entre contas',tipo:'Entre contas',cat:'',valor:v,pago:true,de:a,para:b,conta:a};
   if(it)Object.assign(it,d);else S.months[cur].push({id:uid(),autor:EU,...d});touch(monthKey(ano,cur));fim();render();showBanner(`${brl(v)} passados para: ${ctN(b)}. O saldo da casa continua o mesmo.`);});}
{const o=viewAjustes;viewAjustes=function(){const op=(v,ic,t,d)=>`<label class="cs-op2"><input type="radio" name="csvis" value="${v}" ${VISAO===v?'checked':''} ${v==='casa'&&!juntos()?'disabled':''}>${ic}<span><b>${t}</b><small>${d}</small></span></label>`;
  const c=`<section class="card cs-aj"><h2>Gestão conjunta</h2><div class="note">Escolha o que você quer ver no app.</div><div class="cs-ops" role="radiogroup" aria-label="O que ver no app">${op('meu',`<i class="cs-ic">${svgN('<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20c.6-4 3.7-6 7.5-6s6.9 2 7.5 6"/>')}</i>`,'Finanças pessoais','Só o que é seu')}${op('casa',`<i class="cs-ic">${svgN('<circle cx="9" cy="8" r="3.4"/><path d="M2.5 19.5c.5-3.6 3-5.5 6.5-5.5s6 1.9 6.5 5.5M15.5 4.9a3.4 3.4 0 0 1 0 6.2M18 14.5c2 .8 3.2 2.5 3.5 5"/>')}</i>`,'Finanças conjuntas',juntos()?`${esc(CASA.nomes.m)} e ${esc(CASA.nomes.v)}, somados`:'Abre quando a outra pessoa entrar')}</div>
  <div class="cs-lk"><button type="button" class="btn ghost" data-cs="membros">Pessoas da casa</button>${juntos()?'':'<button type="button" class="btn" data-cs="convite">Convidar com código</button>'}</div></section>`;
  return o().replace('</section>','</section>'+c);};}
function membros(){const pode=!!Y[INIA],c=pode?Y[INIA].config:{bancos:[],donos:{},iniciais:{}},i=c.iniciais||{};
  const op=v=>[['conj','Dos dois'],['m',donoTxt('m')],['v',donoTxt('v')]].map(([k,n])=>`<option value="${k}" ${k===v?'selected':''}>${n}</option>`).join('');
  const {w,fim}=janelaBase(`<form class="modal modal-lista modal-edit" role="dialog" aria-modal="true" aria-labelledby="mbT2" novalidate><div class="sj-top"><h2 id="mbT2">Pessoas e contas da casa</h2><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
   <div class="cs-memb">${['m','v'].filter(k=>CASA.nomes[k]).map(k=>`<div>${av(k)}<span><b>${esc(PES[k].n)}${EU===k?' (você)':''}</b><small>vê e lança tudo</small></span></div>`).join('')}</div>
   <div class="ed-grid"><div class="ed-full ed-lab"><span>Quanto havia em cada conta no começo de ${MESL[+INI.slice(6)-1]} de ${INIA}</span></div>${CTS.filter(z=>z[0]==='conj'||CASA.nomes[z[0]]).map(z=>`<label class="ed-full"><span class="cs-bk">${ctI(z[0])}${esc(z[1])}</span><input class="field" data-in="${z[0]}" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${i[z[0]]?fmtMoeda(i[z[0]]):''}"></label>`).join('')}
   ${c.bancos.map((b,n)=>`<div class="ed-full ed-lab">${esc(b)} (Patrimônio) é de quem?${selApp(`<select class="field" data-dn="${n}">${op(donoB(b,INIA))}</select>`)}</div>`).join('')}</div>
   <button type="button" class="btn danger" data-fimcasa>Encerrar a gestão conjunta</button>
   <div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Cancelar</button><button type="submit" class="btn">Salvar</button></div></form>`,noCelular()?'unica':'');
  w.querySelector('form').addEventListener('submit',e=>{e.preventDefault();const g=yr(INIA).config;g.iniciais={};w.querySelectorAll('[data-in]').forEach(x=>{const v=x.value.trim()?parseBR(x.value):0;if(v)g.iniciais[x.dataset.in]=v;});
    w.querySelectorAll('[data-dn]').forEach(x=>{g.donos[c.bancos[+x.dataset.dn]]=x.value;});touch(cfgKey(INIA));fim();render();showBanner('Contas da casa atualizadas.');});
  w.querySelector('[data-fimcasa]').addEventListener('click',()=>{fim();casaEncerrar();});}
/* trocar entre pessoais e conjuntas com um toque: fica na mesma tela e no mesmo mês */
let VOLTA=null;
function trocaVisao(v){if(!juntos()||v===VISAO)return;if(document.activeElement)document.activeElement.blur();ESCOLHA=v;lsSet('casaVisao',v);VER='';METASEL='';CCSEL='';let av='';
  const fora=(tab==='mes'||tab==='cartoes')?antes(ano,cur):(tab==='ano'||tab==='pat'||tab==='metas')&&ano<INIA;
  if(v==='casa'&&fora){VOLTA={ano,cur};ano=INIA;cur=+INI.slice(6)-1;S=yr(ano);VOLTA.k=ano+'-'+cur;av=`As finanças conjuntas começam em ${MESL[cur].toLowerCase()} de ${INIA}.`;}
  else if(v==='meu'&&VOLTA&&VOLTA.k===ano+'-'+cur){ano=VOLTA.ano;cur=VOLTA.cur;S=yr(ano);VOLTA=null;}
  render();voltarAoTopo();if(av)showBanner(av);}
/* a linha "Finanças conjuntas" tem uma setinha, como a do mês: abre um menu pequeno com as duas opções */
const visBt=document.createElement('button');visBt.type='button';visBt.id='visBt';visBt.setAttribute('aria-haspopup','menu');visBt.setAttribute('aria-expanded','false');
let visMenu=null;const largo=matchMedia('(min-width:1200px)');largo.addEventListener('change',()=>{fechaVis();pintaVis();});
function fechaVis(foco){if(!visMenu)return;visMenu.remove();visMenu=null;visBt.setAttribute('aria-expanded','false');if(foco)visBt.focus();}
function abreVis(){visMenu=document.createElement('div');visMenu.className='vis-menu';visMenu.setAttribute('role','menu');visMenu.setAttribute('aria-label','Qual parte do dinheiro ver');
  visMenu.innerHTML=[['meu',ICO_EU,'Finanças pessoais','Só o que é seu'],['casa',ICO_NOS,'Finanças conjuntas',`${esc(CASA.nomes.m)} e ${esc(CASA.nomes.v)}`]].map(([v,i,t,s])=>`<button type="button" role="menuitemradio" aria-checked="${v===VISAO}" class="${v===VISAO?'on':''}" data-visao="${v}">${i}<span><b>${t}</b><small>${s}</small></span>${v===VISAO?ICO_OK:''}</button>`).join('');
  document.body.appendChild(visMenu);const r=visBt.getBoundingClientRect(),w=visMenu.offsetWidth,rail=!noCelular()&&!largo.matches,x=rail?r.right+10:noCelular()?r.left+r.width/2-w/2:r.left;
  visMenu.style.left=Math.max(10,Math.min(innerWidth-w-10,x))+'px';visMenu.style.top=(rail?r.top:r.bottom+4)+'px';visBt.setAttribute('aria-expanded','true');visMenu.querySelector('.on').focus({focusVisible:false});}
visBt.addEventListener('click',()=>visMenu?fechaVis():abreVis());
document.addEventListener('click',e=>{if(!visMenu)return;const b=e.target.closest('.vis-menu [data-visao]');if(b){fechaVis(true);trocaVisao(b.dataset.visao);}else if(!visBt.contains(e.target))fechaVis();});
document.addEventListener('keydown',e=>{if(!visMenu)return;if(e.key==='Escape')fechaVis(true);else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const l=[...visMenu.children];l[(l.indexOf(document.activeElement)+1)%2].focus();}else if(e.key==='Tab')fechaVis();});
addEventListener('scroll',()=>fechaVis(),{passive:true});
function pintaVis(){const cab=document.querySelector('#topo header'),mc=noCelular()?null:document.querySelector('.lado .ld-marca'),sim=juntos();cab.classList.toggle('com-vis',sim&&!mc);if(mc)mc.classList.toggle('com-vis',sim);
  if(!sim){visBt.remove();return;}
  if(!mc){if(visBt.nextElementSibling!==$n('pMes'))$n('pMes').before(visBt);}else if(largo.matches){const d=mc.querySelector('div');if(visBt.parentNode!==d)d.append(visBt);}else if(visBt.previousElementSibling!==mc)mc.after(visBt);
  visBt.innerHTML=`${VISAO==='meu'?ICO_EU:ICO_NOS}<span>${mc?'':'Meu Bolso - '}Finanças ${VISAO==='meu'?'pessoais':'conjuntas'}</span><svg class="seta" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`;
  visBt.setAttribute('aria-label',`Finanças ${VISAO==='meu'?'pessoais':'conjuntas'}. Trocar`);}
document.addEventListener('change',e=>{if(e.target.name!=='csvis')return;const v=e.target.value;tab='mes';trocaVisao(v);if(!antes(ano,cur)||v==='meu')showBanner(v==='casa'?'Agora você está vendo as finanças conjuntas.':'Agora você está vendo as suas finanças pessoais.');});
/* aba Mês: contas, quem trouxe e quem gastou, e filtro por pessoa */
/* "Só meu" = o que eu lancei; "Nossa casa" = a soma dos dois. São os mesmos lançamentos, vistos de dois jeitos */
const donoCartao=id=>(CARTOES.find(k=>k.id===id)||{}).dono||EU;
/* de quem é cada banco do Patrimônio */
const donoB=(b,y=ano)=>{if(y<INIA)return EU;for(let a=y;a>=INIA;a--){const d=((Y[a]||{}).config||{}).donos;if(d&&d[b])return d[b];}return 'conj';};
/* dois bancos com o mesmo nome (o Itaú de cada um): por dentro o segundo é "Itaú (Vitória)"; na tela aparece só "Itaú", com a marca do dono */
const sufB=d=>` (${d==='conj'?'conjunta':PES[d].n})`, nomeB=(b,y=ano)=>{const f=sufB(donoB(b,y));return b.endsWith(f)?b.slice(0,-f.length):b;};
const minhaMeta=M=>(M.dono||'casa')==='casa'||M.dono===EU;
const donoTxt=d=>d==='conj'||d==='casa'||!d?'Da casa':(x=>x[0].toUpperCase()+x.slice(1))(DE(esc(PES[d].n)));
{const o=semMeta;semMeta=()=>VISAO==='meu'?o().filter(d=>d.x.autor===EU):o();}
{const o=render;render=function(){escolheVisao();window.VISAO_TXT=`Finanças ${VISAO==='meu'?'pessoais':'conjuntas'}`;window.PAT_INI=VISAO==='meu'?'':INI;const pes=VISAO==='meu',meu=pes&&(tab!=='metas'||METAV==='ano')&&tab!=='ajustes',R=S.months[cur],G=[],K=CARTOES,MT=METAS,BK=[];let idx=null;const BC=S.config.bancos;if(pes)METAS=MT.filter(minhaMeta);if(pes)for(const y in Y){BK.push([y,Y[y].config.bancos]);Y[y].config.bancos=Y[y].config.bancos.filter(b=>donoB(b,+y)===EU);}
  if(meu){idx=R.map((x,i)=>i).filter(i=>R[i].autor===EU);for(const y in Y)Y[y].months.forEach((l,m)=>{G.push([y,m,l,Y[y].cc[m].compras]);Y[y].months[m]=l.filter(x=>x.autor===EU);Y[y].cc[m].compras=Y[y].cc[m].compras.filter(x=>tab==='cartoes'?donoCartao(x.cartao)===EU:x.autor===EU);});CARTOES=K.filter(k=>(k.dono||EU)===EU);}
  try{o();}finally{METAS=MT;BK.forEach(([y,b])=>{Y[y].config.bancos=b;});if(meu){G.forEach(([y,m,l,c])=>{Y[y].months[m]=l;Y[y].cc[m].compras=c;});CARTOES=K;}}
  pintaVis();
  if(pendingRender)return;   // há um campo aberto: a tela não foi redesenhada agora
  if(meu)document.querySelectorAll('#lanc [data-ve],#lanc [data-vp],#lanc [data-vx]').forEach(b=>['ve','vp','vx'].forEach(k=>{if(k in b.dataset)b.dataset[k]=idx[+b.dataset[k]];}));
  if(meu&&tab==='mes')document.querySelectorAll('#lanc tr[data-i]').forEach(t=>{t.dataset.i=idx[+t.dataset.i];});
  if(tab==='pat')telaPat(pes,BC); if(tab==='metas')telaMetas(pes); if(tab==='cartoes'&&!pes)telaCartoes();
  $n('h1').innerHTML=`Meu Bolso <span class="cs-h1">- Finanças ${pes?'pessoais':'conjuntas'}</span>`;const t=$n('pTela');if(t)t.innerHTML=`<span class="cs-id">Meu Bolso - Finanças ${VISAO==='meu'?'pessoais':'conjuntas'}</span>`;if(tab==='mes'&&antes(ano,cur))presoDoTopo();else verPreso();if(tab!=='mes'||antes(ano,cur)||!document.querySelector('#view .kpis'))return;
  const ks=document.querySelector('.kpi-saldo');
  const s=saldosContas(),L=S.months[cur],som=f=>L.concat(S.cc[cur].compras.map(x=>({...x,tipo:'Despesa'}))).filter(f).reduce((a,x)=>a+(+x.valor||0),0),k=document.querySelector('#view .kpis');
  if(meu){const env=som(x=>x.tipo==='Entre contas'&&x.de===EU&&x.para==='conj'),v=s[EU];ks.querySelector('.l').textContent='Na sua conta agora';{const pd=som(x=>!x.pago&&x.conta===EU&&(x.tipo==='Despesa'||x.tipo==='Investimento')),e=ks.querySelector('.s');if(e)e.textContent=pd>0?`${brl(pd)} ainda a pagar`:'nada a pagar';}ks.querySelector('.v').textContent=brl(v);sobraTxt(ks,EU);{const c=L.filter(x=>x.pago&&x.autor!==EU&&x.conta===EU&&x.tipo!=='Entre contas'&&!eVale(x.tipo)).reduce((a,x)=>a+(x.tipo==='Despesa'||x.tipo==='Investimento'?-1:1)*(+x.valor||0),0);if(Math.abs(c)>.004)ks.insertAdjacentHTML('beforeend',`<span class="s">${c>0?'inclui':'já desconta'} ${brl(Math.abs(c))} que não ${c>0?'é só seu':'é gasto só seu'}</span>`);}
    k.querySelectorAll('.kpi:not(.kpi-saldo)').forEach(e=>{const b=e.querySelector('button');if(b)b.remove();const l=e.querySelector('.l');if(l.textContent.trim().startsWith('Sobra')){l.textContent='Enviado para a casa';e.querySelector('.v').textContent=brl(env);e.querySelector('.s').textContent='para a conta conjunta';}else if(l.textContent.trim().startsWith('Renda'))l.textContent='Sua renda';else if(l.textContent.trim().startsWith('Gasto'))l.textContent='Seus gastos';});
    {const lc=document.querySelector('#view .grid2>.card'),as=document.querySelector('#view .grid2>aside>.card');(noCelular()?lc:as||lc).insertAdjacentHTML('afterend',`<section class="card cs-contas cs-falta"><div class="cs-ct">${av(EU)}<span><b>${v>0.004?'Falta enviar para a casa':'Tudo já foi para a casa'}</b><small>o que você lança aqui também entra nas finanças conjuntas</small></span>${v>0.004?`<button type="button" class="btn cs-env" data-cs="enviar" data-c="${EU}">Enviar</button>`:''}</div></section>`);}}
  const ren=p=>som(x=>x.tipo==='Renda'&&x.autor===p),gas=p=>som(x=>x.tipo==='Despesa'&&x.autor===p);
  bxTab(L,meu);saldoPreso(meu?s[EU]:s.conj,meu?'Na sua conta':'Na conta conjunta');
  if(!meu){const ou=Math.round((s.m+s.v)*100)/100,z=[...ks.querySelectorAll('.s')].find(e=>/tudo recebido/i.test(e.textContent)),tx=ou>0.004?`+ ${brl(ou)} nas contas de vocês, falta enviar`:'tudo já enviado para a conjunta';
    ks.querySelector('.l').textContent='Na conta conjunta agora';ks.querySelector('.v').textContent=brl(s.conj);sobraTxt(ks,'conj');if(z)z.textContent=tx;else ks.insertAdjacentHTML('beforeend',`<span class="s">${tx}</span>`);}
  if(!meu)document.querySelector('#view .grid2>aside>.card').insertAdjacentHTML('afterend',`<section class="card cs-contas cs-onde"><h2>Onde está o dinheiro</h2>${CTS.map(c=>{const v=s[c[0]],f=c[0]!=='conj'&&v>0.004;return `<div class="cs-ct">${ctI(c[0])}<span><b>${c[1]}</b><small>${c[0]==='conj'?'paga as contas da casa':f?'falta enviar':'tudo já enviado'}</small></span><b class="cs-v">${brl(v)}</b>${f?`<button type="button" class="btn cs-env" data-cs="enviar" data-c="${c[0]}">Enviar</button>`:''}</div>`;}).join('')}<div class="cs-tot"><span>Total dos dois</span><b>${brl(s.conj+s.m+s.v)}</b></div><button type="button" class="btn ghost" data-cs="entre">Passar entre contas</button></section>`);
  if(!meu)(noCelular()?document.querySelector('#view .grid2>.card'):document.querySelector('#view .grid2>aside>.card')).insertAdjacentHTML(noCelular()?'afterend':'beforebegin',`<section class="card cs-um"><h2>De cada um</h2>${(()=>{const vl=p=>som(x=>eVale(x.tipo)&&x.autor===p),t=vl('m')+vl('v')+vl('casa');return partes3('Quem trouxe',k=>ren(k)+vl(k),t>.004?`Inclui ${brl(t)} de vale-alimentação`:'');})()}${partes3('De quem são os gastos',gas)}</section>`);
  const bx=document.getElementById('lanc');if(!bx)return;
  if(!meu)bx.insertAdjacentHTML('beforebegin',`<div class="mt-seg cs-fil" role="group" aria-label="Lançamentos de">${[['','Tudo'],['casa','Dos dois'],['m',esc(PES.m.n)],['v',esc(PES.v.n)]].map(([v,n])=>`<button type="button" data-cs="ver" data-c="${v}" class="${VER===v?'on':''}" aria-pressed="${VER===v}">${n}</button>`).join('')}</div>`);
  bx.querySelectorAll('.vl').forEach(e=>{const b=e.querySelector('[data-ve]');if(!b)return;const x=L[+b.dataset.ve],sub=e.querySelector('.vsubt');
   if(x.tipo==='Entre contas'){e.querySelector('.vi').innerHTML=ICO_TROCA;e.querySelector('.vi').className='vi';const v=e.querySelector('.vv');v.classList.remove('pos');v.textContent=brl(x.valor);sub.innerHTML=`${ctN(x.de)} → ${ctN(x.para)}<br><span class="cs-de">${av(x.autor)}não é renda nem gasto</span>`;e.querySelector('.vsit').remove();}
   else sub.insertAdjacentHTML('beforeend',`<span class="cs-de">${quemI(x.autor)}${eVale(x.tipo)?quemN(x.autor):ctN(x.conta)}</span>`);
   if(!meu&&VER&&x.autor!==VER)e.remove();});
  bx.querySelectorAll('.vfatura').forEach(e=>{const c=e.querySelector('[data-card]').dataset.card,z=e.querySelector('.vl .vsubt');if(z&&meu)z.textContent='Só as suas compras. A fatura inteira está em Cartões';if(z)z.insertAdjacentHTML('beforeend',`<span class="cs-de">${av(donoCartao(c))}${quemN(donoCartao(c))}</span>`);});
  bx.querySelectorAll('.vcp').forEach(e=>{const b=e.querySelector('[data-vce]'),x=S.cc[cur].compras.find(z=>z.id===b.dataset.vce);if(x)e.querySelector('.vsubt').insertAdjacentHTML('beforeend',`<span class="cs-de">${quemI(x.autor)}${quemN(x.autor)}</span>`);});
  if(!meu&&VER)bx.querySelectorAll('.vfatura').forEach(e=>{const c=e.querySelector('[data-card]').dataset.card,l=S.cc[cur].compras.filter(x=>x.cartao===c),mi=l.filter(x=>x.autor===VER);if(!mi.length){e.remove();return;}if(mi.length===l.length)return;
    e.querySelectorAll('.vcp').forEach(p=>{if(!mi.some(x=>x.id===p.querySelector('[data-vce]').dataset.vce))p.remove();});
    const z=l=>l.reduce((a,x)=>a+(+x.valor||0),0),ab=e.querySelector('.vl .vabre');e.querySelector('.vl .vv').textContent=brl(z(mi));if(ab.firstChild.nodeType===3)ab.firstChild.textContent=`${mi.length} de ${l.length} compras`;
    e.querySelector('.vl').insertAdjacentHTML('afterend',`<div class="cs-fi">Só ${VER==='casa'?'o que é dos dois':'o que é '+DE(quemN(VER))}. A fatura inteira é ${brl(z(l))}.</div>`);});
  bx.querySelectorAll('.vdia').forEach(d=>{if(!d.querySelector('.vl'))d.remove();});};}
/* computador: quem e de qual conta, em cada linha da tabela */
function sobraTxt(ks,c){const v=vemDeAntes()[c];if(Math.abs(v)>.004)ks.insertAdjacentHTML('beforeend',`<span class="s cs-sobra">${v>0?'inclui':'já desconta'} ${brl(Math.abs(v))} que ${v>0?'veio':'faltou'} de antes</span>`);}
/* um total dividido entre o que é dos dois, de um e do outro */
function partes3(t,f,nota){const v={casa:f('casa'),m:f('m'),v:f('v')},z=v.casa+v.m+v.v||1,cor={casa:'var(--accent)',m:PES.m.c,v:PES.v.c},K=['casa','m','v'];
  return `<div class="cs-par">${t?`<div class="cs-pt"><b>${t}</b><span>${brl(v.casa+v.m+v.v)}</span></div>`:''}<div class="cs-bar">${K.filter(k=>v[k]>0).map(k=>`<i style="width:${v[k]/z*100}%;background:${cor[k]}"></i>`).join('')}</div><div class="cs-p3">${K.map(k=>`<span>${quemI(k)}<span>${quemN(k)}</span><b>${brl(v[k])}</b></span>`).join('')}</div>${nota?`<div class="note cs-nt">${nota}</div>`:''}</div>`;}
/* computador: a mesma filtragem nas faturas da aba Mês */
{const o=blocoFaturasMes;blocoFaturasMes=function(){const c=S.cc[cur],T=c.compras;if(VISAO==='meu'||!VER)return o();c.compras=T.filter(x=>x.autor===VER);try{return o();}finally{c.compras=T;}};}
function bxFat(meu){document.querySelectorAll('#view .ccfat').forEach(e=>{const c=e.querySelector('[data-card]').dataset.card,n=e.querySelector('.note'),l=S.cc[cur].compras.filter(x=>x.cartao===c),t=l.reduce((a,x)=>a+(+x.valor||0),0);
  if(!meu&&VER&&l.some(x=>x.autor!==VER))n.insertAdjacentHTML('beforeend',` · fatura inteira: ${brl(t)}`);n.insertAdjacentHTML('afterend',`<span class="cs-de">${av(donoCartao(c))}Cartão ${DE(esc(PES[donoCartao(c)].n))}</span>`);
  if(!meu&&!F.cat){const it=comprasFatura(c).filter(x=>!VER||x.autor===VER);e.nextElementSibling&&e.nextElementSibling.classList.contains('fat-lista')&&e.nextElementSibling.querySelectorAll('.fat-item .fat-x').forEach((d,i)=>{if(it[i])d.insertAdjacentHTML('beforeend',`<span class="cs-de">${quemI(it[i].autor)}${quemN(it[i].autor)}</span>`);});}});}
function bxTab(L,meu){bxFat(meu);document.querySelectorAll('#lanc tr[data-i]').forEach(tr=>{const x=L[+tr.dataset.i];if(!x)return;const d=tr.querySelector('.c-desc');
  if(x.tipo==='Entre contas'){d.insertAdjacentHTML('beforeend',`<span class="cs-de">${av(x.autor)}${ctN(x.de)} → ${ctN(x.para)}</span>`);tr.querySelector('.c-cn').textContent='não é renda nem gasto';tr.querySelector('.paid').remove();}
  else d.insertAdjacentHTML('beforeend',`<span class="cs-de">${quemI(x.autor)}${eVale(x.tipo)?quemN(x.autor):ctN(x.conta)}</span>`);if(!meu&&VER&&x.autor!==VER)tr.remove();});}
/* Cartões, nas conjuntas: separados por dono, e cada compra diz de quem é */
function telaCartoes(){const V=document.getElementById('view'),g=V.querySelector('.carteira.grade'),fs=faturasDoMes(S,cur),d=k=>DE(esc(PES[k].n));
  if(g){const novo=g.querySelector('.novo');['m','v'].forEach(p=>{const l=CARTOES.filter(k=>(k.dono||EU)===p),t=l.reduce((a,k)=>a+((fs.find(f=>f.id===k.id)||{}).total||0),0),h=document.createElement('div');h.className='cs-gr';
      h.innerHTML=`${av(p)}<h3>Cartões ${d(p)}</h3><span>${l.length?brl(t):'nenhum cartão'}</span>`;g.insertBefore(h,novo);l.forEach(k=>{const b=[...g.querySelectorAll('[data-ccsel]')].find(z=>z.dataset.ccsel===k.id);if(b)g.insertBefore(b,novo);});});
    const t=g.closest('.card').querySelector('h2');if(t)t.textContent='Cartões dos dois';}
  const K=CARTOES.find(k=>k.id===CCSEL),h=V.querySelector('.ccfatura h2');if(K&&h)h.insertAdjacentHTML('afterend',`<span class="cs-de">${av(K.dono||EU)}Cartão ${d(K.dono||EU)}</span>`);
  V.querySelectorAll('tr[data-cc]').forEach(r=>{const x=S.cc[cur].compras.find(z=>z.id===r.dataset.cc);if(x)r.querySelector('.c-desc').insertAdjacentHTML('beforeend',`<span class="cs-de">${quemI(x.autor)}${quemN(x.autor)}</span>`);});}
{const o=janelaEditarCartao;janelaEditarCartao=function(id){o(id);window.CDONO=EU;const k=id&&CARTOES.find(z=>z.id===id);if(k)window.CDONO=k.dono||EU;if(VISAO==='meu')return;const w=[...document.querySelectorAll('.modal-fundo')].pop();
  w.querySelector('#ekNome').closest('label').insertAdjacentHTML('afterend',`<div class="ed-full ed-lab"><span>De quem é o cartão?</span><div class="cs-seg" role="radiogroup" aria-label="De quem é o cartão">${['m','v'].map(p=>`<label><input type="radio" name="cdn" value="${p}" ${p===CDONO?'checked':''}><span>${av(p)}${quemN(p)}</span></label>`).join('')}</div></div>`);
  w.addEventListener('change',e=>{if(e.target.name==='cdn')CDONO=e.target.value;});
  w.querySelector('form').addEventListener('submit',()=>{if(k){const a=k.dono;k.dono=CDONO;setTimeout(()=>{if(w.isConnected)k.dono=a;},0);}},true);};}
/* Patrimônio: nas pessoais, só os seus bancos; nas conjuntas, a soma de todos, com o dono de cada um */
function telaPat(pes,BC){const V=document.getElementById('view'),vis=pes?BC.filter(b=>donoB(b)===EU):BC,k=V.querySelector('.kpis');
  V.querySelectorAll('[data-bank]').forEach(i=>{i.dataset.bank=BC.indexOf(vis[+i.dataset.bank]);});V.querySelectorAll('[data-delbank]').forEach(i=>{i.dataset.delbank=BC.indexOf(vis[+i.dataset.delbank]);});
  V.querySelectorAll('tbody tr').forEach((t,i)=>{if(vis[i])t.cells[0].innerHTML=pes?esc(nomeB(vis[i])):`<span class="cs-bk">${ctI(donoB(vis[i]))}${esc(nomeB(vis[i]))}</span>`;});
  const C=S.config,ul=[...Array(12).keys()].reverse().find(m=>BC.some(b=>(C.patrimonio[b]||[])[m]!=null)),sm=d=>BC.filter(b=>donoB(b)===d).reduce((a,b)=>a+(+((C.patrimonio[b]||[])[ul])||0),0),tot=sm('conj')+sm('m')+sm('v')||1;
  if(pes)k.querySelectorAll('.v').forEach(e=>{if(vis.includes(e.textContent))e.textContent=nomeB(e.textContent);});
  k.insertAdjacentHTML('afterend',`<section class="card cs-contas"><h2>${pes?'Seus bancos':'Detalhamento do dinheiro do casal'}</h2>${pes?vis.map(b=>`<div class="cs-ct">${ctI(EU)}<span><b>${esc(nomeB(b))}</b></span><b class="cs-v">${brl((C.patrimonio[b]||[])[ul]||0)}</b></div>`).join('')+'<div class="note">A conta conjunta aparece só nas finanças conjuntas, para não ser contada duas vezes.</div>'
    :`<div class="cs-bar"><i style="width:${sm('conj')/tot*100}%;background:var(--accent)"></i><i style="width:${sm('m')/tot*100}%;background:${PES.m.c}"></i><i style="width:${sm('v')/tot*100}%;background:${PES.v.c}"></i></div>${[['conj','Dos dois'],['m',donoTxt('m')],['v',donoTxt('v')]].map(([d,n])=>`<div class="cs-ct">${ctI(d)}<span><b>${n}</b><small>${BC.filter(b=>donoB(b)===d).map(b=>esc(nomeB(b))).join(', ')||'nenhum banco'}</small></span><b class="cs-v">${brl(sm(d))}</b></div>`).join('')}`}
    <button type="button" class="btn cs-env" data-cs="saldos">Atualizar saldos do mês</button></section>`);
  const f=V.querySelector('#bankForm');if(f&&!pes)f.querySelector('button').insertAdjacentHTML('beforebegin',selApp(`<select class="field" id="csDono" aria-label="De quem é"><option value="conj">Dos dois</option><option value="m">${donoTxt('m')}</option><option value="v">${donoTxt('v')}</option></select>`));}
document.addEventListener('submit',e=>{if(e.target.id!=='bankForm'||ano<INIA)return;e.preventDefault();e.stopImmediatePropagation();const i=e.target.querySelector('#bankName'),n=i.value.trim(),q=e.target.querySelector('#csDono'),d=q?q.value:EU,C=S.config;if(!n)return;
  if(C.bancos.some(b=>donoB(b)===d&&limpo(nomeB(b))===limpo(n))){showBanner(d==='conj'?'A casa já tem um banco com esse nome.':d===EU?'Você já tem um banco com esse nome.':`${PES[d].n} já tem um banco com esse nome.`,true);return;}
  let k=n;if(C.bancos.includes(k))k=n+sufB(d);for(let z=2;C.bancos.includes(k);z++)k=n+' '+z+sufB(d);
  C.donos=C.donos||{};C.donos[k]=d;C.bancos.push(k);C.patrimonio[k]=Array(12).fill(null);touch(cfgKey(ano));i.blur();render();showBanner(`Banco "${n}" adicionado: ${d==='conj'?'dos dois':DE(PES[d].n)}.`);},true);
function janelaSaldos(){const pes=VISAO==='meu',C=S.config,l=C.bancos.filter(b=>pes?donoB(b)===EU:true),h=new Date(),m=ano===h.getFullYear()?h.getMonth():11;
  const {w,fim}=janelaBase(`<form class="modal modal-lista modal-edit" role="dialog" aria-modal="true" aria-labelledby="slT" novalidate><div class="sj-top"><div><h2 id="slT">Saldos de ${MESL[m]}</h2><div class="note">Quanto há em cada banco no fim do mês</div></div><button type="button" class="sj-x" data-r="0" aria-label="Fechar">×</button></div>
   <div class="ed-grid">${l.map((b,i)=>`<label class="ed-full"><span class="cs-bk">${ctI(donoB(b))}${esc(nomeB(b))}</span><input class="field" data-sl="${i}" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${(C.patrimonio[b]||[])[m]!=null?fmtMoeda(C.patrimonio[b][m]):''}"></label>`).join('')}</div>
   <div class="modal-bt"><button type="button" class="btn cancela" data-r="0">Cancelar</button><button type="submit" class="btn">Salvar</button></div></form>`,noCelular()?'unica':'');
  w.querySelector('form').addEventListener('submit',e=>{e.preventDefault();w.querySelectorAll('[data-sl]').forEach(i=>{const b=l[+i.dataset.sl],a=C.patrimonio[b]=C.patrimonio[b]||Array(12).fill(null);a[m]=i.value.trim()?parseBR(i.value):null;});touch(cfgKey(ano));fim();render();showBanner(`Saldos de ${MESL[m]} atualizados.`);});}
/* Metas: da casa ou de uma pessoa */
let MDONO='casa';
const donoTag=M=>`<span class="cs-de cs-dono">${ctI(M.dono==='casa'||!M.dono?'conj':M.dono)}${donoTxt(M.dono)}</span>`;
function telaMetas(pes){const V=document.getElementById('view');V.querySelectorAll('[data-mt=abrir]').forEach(b=>b.querySelector('.mt-bar').insertAdjacentHTML('beforebegin',donoTag(metaDe(b.dataset.id))));
  if(pes)V.querySelectorAll('.mt-pg .kpi .s').forEach(e=>{e.textContent=e.textContent.split(' · ')[0];});
  const M=metaDe(METASEL);if(!M)return;const its=metaItens(M.id),fx=V.querySelector('.mt-fixo');if(!fx)return;fx.querySelector('.mt-bar').insertAdjacentHTML('beforebegin',donoTag(M));
  V.querySelectorAll('.mt-lista li').forEach(li=>{const b=li.querySelector('[data-dep]'),d=b&&its.find(z=>z.x.id===b.dataset.dep);if(d)li.querySelector('.mt-dq').insertAdjacentHTML('beforeend',`<span class="cs-de">${quemI(d.x.autor)}${ctN(d.x.conta)}</span>`);});
  if(!M.dono||M.dono==='casa'){const q=p=>its.filter(d=>d.x.pago&&d.x.autor===p).reduce((a,d)=>a+(+d.x.valor||0),0);
    V.querySelector('.mt-col').insertAdjacentHTML('beforeend',`<section class="card cs-um"><h2>Quanto cada um colocou</h2>${partes3('',q)}</section>`);}}
{const o=janelaMeta;janelaMeta=function(id,ico){const M=id?metaDe(id):null,d=M?(M.dono||'casa'):VISAO==='meu'?EU:'casa',ou=d==='casa'||d===EU?EU:d;o(id,ico);const w=[...document.querySelectorAll('.modal-fundo')].pop();
  w.querySelector('.ed-grid').insertAdjacentHTML('afterbegin',`<div class="ed-full ed-lab"><span>De quem é a meta?</span><div class="cs-seg" role="radiogroup" aria-label="De quem é a meta">${[['casa','Da casa',ctI('conj')],[ou,ou===EU?'Só minha':donoTxt(ou),av(ou)]].map(([v,n,i])=>`<label><input type="radio" name="csd" value="${v}" ${v===d?'checked':''}><span>${i}${n}</span></label>`).join('')}</div></div>`);
  w.querySelector('form').addEventListener('submit',()=>{MDONO=w.querySelector('[name=csd]:checked').value;if(M)M.dono=MDONO;},true);};}
const contaSel=(id,v)=>`<div class="ed-full ed-lab">Sai de qual conta?${selApp(`<select class="field" id="${id}">${contas(v).map(c=>`<option value="${c[0]}" ${c[0]===v?'selected':''}>${c[1]}</option>`).join('')}</select>`)}</div>`;
const ligar=w=>w.addEventListener('change',e=>{if(e.target.name==='csq')AUT=e.target.value;if(e.target.id==='csCt')CT=e.target.value;});
{const o=janelaDeposito;janelaDeposito=function(M){CT=!M.dono||M.dono==='casa'?'conj':EU;AUT=CT==='conj'&&VISAO!=='meu'?'casa':EU;o(M);const w=[...document.querySelectorAll('.modal-fundo')].pop();w.querySelector('.ed-chk').insertAdjacentHTML('beforebegin',contaSel('csCt',CT)+(CT==='conj'?quemSel(AUT,'Quem está colocando?'):''));ligar(w);};}
/* na escolha de meta de um investimento, só as da casa e as minhas */
{const o=cpMontar;cpMontar=function(box){if(box.dataset.kind!=='meta')return o(box);const T=METAS;METAS=T.filter(minhaMeta);try{o(box);}finally{METAS=T;}};}
document.getElementById('view').addEventListener('click',e=>{const b=e.target.closest('[data-cs]');if(!b)return;const a=b.dataset.cs;if(a==='convite')casaConvite();else if(a==='membros')membros();else if(a==='saldos')janelaSaldos();else if(a==='enviar')janelaEntre(b.dataset.c);else if(a==='entre')janelaEntre(EU);else if(a==='ver'){VER=b.dataset.c;render();}});
/* lançar falando: a conferência mostra a pessoa e a conta de cada item */
{const o=janelaConferir;janelaConferir=function(it,t){o(it,t);if(antes(ano,cur))return;const w=[...document.querySelectorAll('.modal-fundo')].pop(),L=w.querySelector('.vz-lista');let n=0;
  const poe=el=>{if(el.querySelector('.vz-ct'))return;const i='vq'+(n++),g=k=>el.querySelector(`[data-k="${k}"]`),tp=()=>w.querySelector('#vT'+el.dataset.vi).value;
    el.querySelector('.ed-grid').insertAdjacentHTML('beforeend',`<div class="ed-full ed-lab vz-ct">Conta${selApp(`<select class="field" data-vct>${contas().map(c=>`<option value="${c[0]}">${esc(c[1])}</option>`).join('')}</select>`)}</div>${VISAO==='meu'?'':`<div class="ed-full ed-lab"><span class="vz-q"></span><div class="cs-seg cs-3" role="radiogroup">${['casa','m','v'].map(p=>`<label><input type="radio" name="${i}" value="${p}"><span>${quemI(p)}${quemN(p)}</span></label>`).join('')}</div></div>`}`);
    let mao=false,maoC=false,sozinho=false;const ct=el.querySelector('[data-vct]');
    const ve=()=>{const t=tp(),card=t==='Despesa'&&!!g('onde').value;el.querySelector('.vz-ct').hidden=card;
      if(!maoC){const v=VISAO==='meu'?EU:t==='Renda'?(nome(g('desc').value)||EU):'conj';if(ct.value!==v){sozinho=true;ct.value=v;ct.dispatchEvent(new Event('change',{bubbles:true}));sozinho=false;}}
      if(VISAO==='meu')return;el.querySelector('.vz-q').textContent=rotQuem(t);const R=v=>el.querySelector(`[name=${i}][value=${v}]`),at=el.querySelector(`[name=${i}]:checked`);
      R('casa').closest('label').hidden=eVale(t);R('casa').closest('.cs-seg').classList.toggle('cs-3',!eVale(t));
      if(!mao||(at&&at.value==='casa'&&eVale(t)))R(sugere(t,card?'conj':ct.value,g('desc').value)).checked=true;};
    el.addEventListener('change',e=>{if(sozinho)return;if(e.target.name===i)mao=true;else{if(e.target===ct)maoC=true;setTimeout(ve,0);}});
    el.addEventListener('input',e=>{if(e.target===g('desc'))ve();});ve();
    el.__q=()=>({desc:g('desc').value.trim(),valor:parseBR(g('valor').value),conta:ct.value,autor:VISAO==='meu'?EU:el.querySelector(`[name=${i}]:checked`).value});};
  const todos=()=>L.querySelectorAll('.vz-item').forEach(poe);todos();new MutationObserver(todos).observe(L,{childList:true});
  w.querySelector('form').addEventListener('submit',()=>{VOZ=[...L.querySelectorAll('.vz-item')].map(e=>e.__q());setTimeout(()=>{VOZ=[];},0);},true);};}
/* Relatórios, "Ver" e janela de reembolsos: valem para a visão escolhida e para o MÊS pedido (antes da casa, é sempre pessoal) */
let DENTRO=false;
const visaoMes=(y,m,v)=>!juntos()||antes(y,m)?'meu':v||ESCOLHA;
function soVisao(y,m,f,v){if(DENTRO)return f();const q=visaoMes(y,m,v),G=[],K=[],A=VISAO;DENTRO=true;VISAO=q;
  if(q==='meu')for(const a in Y){const z=Y[a];K.push([z,z.config.bancos]);z.config.bancos=z.config.bancos.filter(b=>donoB(b,+a)===EU);z.months.forEach((l,i)=>{G.push([z,i,l,z.cc[i].compras]);z.months[i]=l.filter(x=>x.autor===EU);z.cc[i].compras=z.cc[i].compras.filter(x=>x.autor===EU);});}
  try{return f();}finally{G.forEach(([z,i,l,c])=>{z.months[i]=l;z.cc[i].compras=c;});K.forEach(([z,b])=>{z.config.bancos=b;});VISAO=A;DENTRO=false;}}
const deN=k=>k==='casa'||k==='conj'||!k?'dos dois':DE((PES[k]||PES.m).n), ctTxt=k=>k==='conj'?'conta conjunta':'conta '+deN(k);
function montaRel(y,m,v){const q=visaoMes(y,m,v),an=antes(y,m),cs=q==='casa',L=yr(y).months[m],CC=yr(y).cc[m].compras,s=an?null:saldosContas(y,m),va=an?null:saldosContas(m?y:y-1,m?m-1:11);
  const som=f=>L.reduce((a,x)=>a+(f(x)?+x.valor||0:0),0),ent=L.filter(x=>x.tipo==='Entre contas'&&(cs||x.de===EU||x.para===EU)),k=cs?'conj':EU;
  const bt=(z,ic,t)=>`<button type="button" data-rlv="${z}" class="${q===z?'on':''}" aria-pressed="${q===z}">${ic}${t}</button>`;
  return {txt:cs?'Finanças conjuntas':'Finanças pessoais',casal:cs,nomes:`${CASA.nomes.m} e ${CASA.nomes.v}`,arq:cs?'conjuntas':'pessoais',
    saldo:an?null:{t:cs?'Na conta conjunta':'Na sua conta',v:s[k],antes:va[k]},
    enviado:an||cs?null:som(x=>x.tipo==='Entre contas'&&x.de===EU&&x.para==='conj'),
    aPagar:an||cs?null:som(x=>!x.pago&&x.conta===EU&&(x.tipo==='Despesa'||x.tipo==='Investimento')),
    dono:x=>an||!x?'':cs?deN(x.autor)+(x.conta&&!eVale(x.tipo)&&x.conta!==(x.autor==='casa'?'conj':x.autor)?', '+ctTxt(x.conta):''):x.conta==='conj'?'conta conjunta':'',
    banco:(b,a)=>({n:nomeB(b,a),d:cs?(t=>t[0].toUpperCase()+t.slice(1))(deN(donoB(b,a))):''}),
    troca:()=>!juntos()?'':an?`<p class="note rl-an">As finanças conjuntas começam em ${MESL[+INI.slice(6)-1].toLowerCase()} de ${INIA}. Este mês é só seu.</p>`:`<div class="vis-seg rl-vis" role="group" aria-label="Relatório de quais finanças">${bt('meu',ICO_EU,'Pessoais')}${bt('casa',ICO_NOS,'Conjuntas')}</div>`,
    secoes:an?null:P=>{
      if(cs){const comp=CC.map(x=>({...x,tipo:'Despesa'})),soma=(l,f)=>l.reduce((a,x)=>a+(f(x)?+x.valor||0:0),0),T3=(t,f)=>{const v=['casa','m','v'].map(p=>[p,f(p)]),z=v.reduce((a,x)=>a+x[1],0);P.grupo(t,P.V(z));v.forEach(([p,n])=>{P.cabe(20);const y0=P.y(),N=p==='casa'?'Dos dois':PES[p].n;P.T(48,y0,pdfCorta(N,10,150),10);P.RET(205,y0-1,220,9,'0.91 0.94 0.92');if(z>0&&n>0)P.RET(205,y0-1,Math.max(2,220*n/z),9,p==='casa'?'0.122 0.373 0.275':p==='m'?'0.145 0.388 0.922':'0.753 0.149 0.478');P.TD(465,y0,pct(z>0?n/z:0),9.5,false,'0.3 0.36 0.33');P.TD(547,y0,P.V(n),10,true);P.desce(20);});P.desce(6);};
        const vl=soma(L,x=>eVale(x.tipo));P.titulo('De cada um',null,'Quem trouxe o dinheiro e de quem são os gastos (antes dos reembolsos).');
        T3(vl>0.004?'Quem trouxe, com o vale':'Quem trouxe',p=>soma(L,x=>(x.tipo==='Renda'||eVale(x.tipo))&&x.autor===p));T3('De quem são os gastos',p=>soma(L.concat(comp),x=>x.tipo==='Despesa'&&x.autor===p));
        P.titulo('Onde está o dinheiro',P.V(s.conj+s.m+s.v),'O que há em cada conta, com a sobra dos meses anteriores.');
        CTS.forEach(c=>P.linha(c[1],c[0]==='conj'?'paga as contas da casa':s[c[0]]>0.004?'falta enviar para a conjunta':'tudo já enviado',P.V(s[c[0]])));}
      if(ent.length){P.titulo('Entre contas',null,'Dinheiro que só mudou de lugar: não é renda nem gasto.');ent.forEach(x=>P.linha(`${(t=>t[0].toUpperCase()+t.slice(1))(ctTxt(x.de))} para ${ctTxt(x.para)}`,x.data?fmtData(x.data):'',P.V(x.valor)));}
    }};}
comVisaoDe=(y,m,f,v)=>{if(REL)return f();REL=montaRel(y,m,v);try{return soVisao(y,m,f,v);}finally{REL=null;}};
{const a=pdfRelatorio,b=pdfRenda,c=pdfGastoReal,p=pdfReembolso;pdfRelatorio=(y,m,...x)=>comVisaoDe(y,m,()=>a(y,m,...x));pdfRenda=(y,m)=>comVisaoDe(y,m,()=>b(y,m));pdfGastoReal=(y,m)=>comVisaoDe(y,m,()=>c(y,m));pdfReembolso=(y,m,q)=>comVisaoDe(y,m,()=>p(y,m,q));
 const d=itensReembolso,e=rendaItens,g=gastoRealItens;itensReembolso=(y,m)=>soVisao(y,m,()=>d(y,m));rendaItens=(y,m)=>soVisao(y,m,()=>e(y,m));gastoRealItens=(y,m)=>soVisao(y,m,()=>g(y,m));const h=itensReserva;itensReserva=(y,m)=>soVisao(y,m,()=>h(y,m));const r=htmlReserva;htmlReserva=(y,m)=>r(y,m)+(ESCOLHA==='meu'&&juntos()?'<div class="note">Aqui aparecem só as suas compras. As compras "Dos dois" estão nas finanças conjuntas.</div>':'');}
/* o backup leva também o que é da casa */
{const o=exportar;exportar=function(){const D=DOCS,N={};for(const k in D)if(!coberta(k))N[k]=D[k];for(const k in B().itens)N[k]={data:CasaSync.monta(k,CasaSync.vivos(B(),k))};DOCS=N;try{o();}finally{DOCS=D;}};}
casaCoberta=coberta;casaNomes=nomes;casaMembros=membros;

}
document.head.insertAdjacentHTML('beforeend',`<style>
.vis-seg{display:grid;grid-template-columns:1fr 1fr;gap:3px;padding:3px;border-radius:14px;background:rgba(255,255,255,.14)}.vis-seg[hidden]{display:none}
.vis-seg button{display:flex;align-items:center;justify-content:center;gap:8px;min-height:40px;border:0;border-radius:11px;background:none;color:inherit;font:600 15px var(--body);cursor:pointer;padding:0 6px}.vis-seg svg{width:19px;height:19px;flex:none}
.vis-seg button.on{background:var(--imp-soft);color:var(--imp-tx)}.vis-seg button:active{transform:scale(.98)}
.rl-vis{background:var(--bg);color:var(--muted)}.rl-an{margin:0;text-align:center}
#visBt{display:flex;align-items:center;justify-content:center;gap:4px;border:0;background:none;color:#fff;font:500 13px/1.2 var(--body);cursor:pointer;border-radius:10px;white-space:nowrap}#visBt>svg{width:20px;height:20px;flex:none}#visBt>svg:not(.seta){display:none}#visBt .seta{width:16px;height:16px;color:var(--imp);transition:transform .15s}#visBt[aria-expanded=true] .seta{transform:rotate(180deg)}#visBt:active{background:rgba(255,255,255,.14)}#visBt:focus-visible{outline:2px solid #fff;outline-offset:1px}
.vis-menu{position:fixed;z-index:60;min-width:244px;padding:6px;border-radius:16px;background:var(--surface);color:var(--ink);border:1px solid var(--line);box-shadow:0 14px 34px -8px rgba(0,0,0,.45);display:flex;flex-direction:column;gap:2px;animation:visA .14s ease-out}@keyframes visA{from{opacity:0;transform:translateY(-6px)}}@media (prefers-reduced-motion:reduce){.vis-menu{animation:none}}
.vis-menu button{display:flex;align-items:center;gap:12px;min-height:54px;padding:6px 12px;border:0;border-radius:11px;background:none;color:inherit;text-align:left;font-family:var(--body);cursor:pointer}.vis-menu button:hover{background:var(--bg)}.vis-menu button.on{background:var(--imp-soft);color:var(--imp-tx)}.vis-menu svg{width:21px;height:21px;flex:none}.vis-menu span{flex:1}.vis-menu b{display:block;font-size:15px;font-weight:600}.vis-menu small{display:block;font-size:13px;opacity:.8}
@media (max-width:899px){.topo header.com-vis,.topo.preso header.com-vis{row-gap:0}.com-vis>.logo-m,.com-vis>.hright{grid-row:1/3}.com-vis>.hright{grid-column:3}#visBt{grid-column:2;grid-row:1;justify-self:center;min-height:32px;padding:4px 10px 2px}.com-vis>#pMes{grid-column:2;grid-row:2;min-height:36px;padding-top:0}.com-vis #pTela{display:none}.topo header.com-vis .status{top:calc(50% - 26px)}}
@media (min-width:900px){.ld-marca.com-vis #ldVis{display:none}.ld-marca #visBt{padding:4px 6px;margin:0 0 -4px -6px}}
@media (min-width:900px) and (max-width:1199px){.lado>#visBt{width:56px;height:40px;margin:-10px 0 -8px}.lado>#visBt span{display:none}#visBt>svg:not(.seta){display:block}}
.cs-av{width:22px;height:22px;border-radius:50%;background:var(--p);color:#fff;display:inline-grid;place-items:center;font:700 12px/1 var(--body);font-style:normal;flex:none}
.cs-dois{width:auto;background:none;display:inline-flex;border-radius:0}.cs-dois .cs-av+.cs-av{margin-left:-4px;box-shadow:0 0 0 2px var(--surface)}
.cs-op{gap:10px}.onde-op.cs-op i{height:22px}.onde-op.cs-op .cs-av:not(.cs-dois){width:22px;border-radius:50%;background:var(--p)}.onde-op.cs-op .cs-dois{width:auto;background:none}
.cs-id{font:400 12px/1.3 var(--body)!important;letter-spacing:.01em;white-space:nowrap}
.cs-ops{display:flex;flex-direction:column;gap:8px}.cs-op2{display:flex;align-items:center;gap:12px;min-height:60px;padding:8px 12px;border:1px solid var(--line);border-radius:12px;cursor:pointer}.cs-op2:has(:checked){border-color:var(--accent);background:var(--accent-soft)}.cs-op2 input{width:20px;height:20px;margin:0;accent-color:var(--accent);flex:none}.cs-op2>.cs-av:not(.cs-dois){width:26px;height:26px;margin:0 7px}.cs-op2>.cs-dois{min-width:40px}.cs-op2 span{flex:1;min-width:0}.cs-op2 b{display:block;font-weight:600;font-size:15px}.cs-op2 small{display:block;font-size:13px;line-height:1.35;color:var(--muted)}.cs-h1{font-weight:500;font-size:.72em;opacity:.8}.cs-g2{display:grid;gap:16px}@media (min-width:900px){.cs-g2{grid-template-columns:1fr 1fr;align-items:start}}.cs-bk{display:inline-flex;align-items:center;gap:8px;font-weight:600}.cs-dono{margin:-4px 0 0;font-size:13px;color:var(--muted)}#bankForm .catpick{min-width:150px}#lanc td .cs-de{font-size:13px;color:var(--muted)}
.cs-ic{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;background:var(--imp-soft);color:var(--imp-tx);flex:none}.cs-ic svg{width:22px;height:22px}.cs-lk{display:flex;flex-wrap:wrap;gap:8px}
.cs-contas,.cs-um{gap:12px}.cs-contas h2,.cs-um h2{font-size:18px}
.cs-ct,.cs-memb>div{display:flex;align-items:center;gap:10px}.cs-ct{gap:8px}.cs-ct>i{min-width:40px;justify-content:center}.cs-ct>.cs-av:not(.cs-dois){min-width:26px;height:26px;margin:0 7px}
.cs-ct span,.cs-memb span{flex:1;min-width:0}.cs-ct small,.cs-memb small{display:block;font-size:13px;line-height:1.3;color:var(--muted)}.cs-ct b,.cs-memb b{font-weight:600;font-size:14.5px}.cs-v{font-variant-numeric:tabular-nums;white-space:nowrap}
.cs-env{min-height:40px;padding:4px 10px;font-size:13.5px;background:var(--imp);border-color:var(--imp);color:var(--imp-ink)}.cs-memb{display:flex;flex-direction:column;gap:12px}.cs-memb .cs-av{width:36px;height:36px;font-size:16px}
.cs-pt,.cs-pl{display:flex;justify-content:space-between;align-items:center;font-size:14.5px;font-variant-numeric:tabular-nums}.cs-pt b{font-weight:600}.cs-pl span{display:inline-flex;align-items:center;gap:6px}
.cs-bar{display:flex;gap:2px;height:10px;border-radius:5px;overflow:hidden;margin:6px 0}.cs-bar i{display:block}.cs-par+.cs-par{border-top:1px solid var(--line);padding-top:12px}
.cs-de{display:flex;align-items:center;gap:6px;margin-top:4px}.cs-de .cs-av{width:18px;height:18px;font-size:10.5px}
.cs-de .cs-av.cs-dois{width:auto}
.cs-tot{display:flex;justify-content:space-between;border-top:1px solid var(--line);padding-top:10px;font-size:14.5px;font-variant-numeric:tabular-nums}.cs-tot b{font-weight:700}
#csFix{position:absolute;left:0;right:0;top:100%;display:flex;align-items:baseline;justify-content:center;flex-wrap:wrap;gap:2px 8px;background:var(--brand);color:#fff;padding:4px 10px 12px;border-radius:0 0 22px 22px;border-bottom:4px solid var(--imp);font-size:13px;transform:translateY(-12px);opacity:0;visibility:hidden;transition:transform .2s,opacity .2s,visibility .2s}
#csFix.on{transform:none;opacity:1;visibility:visible}#csFix b{font:700 19px/1.2 var(--display);font-variant-numeric:tabular-nums}
.cs-dif{font:700 13px/1 var(--body);font-style:normal;padding:4px 8px;border-radius:20px;background:rgba(255,255,255,.92);animation:csd .3s}.cs-dif.men{color:#a3211a}.cs-dif.mai{color:#17603f}@keyframes csd{from{transform:scale(.7);opacity:0}}
@media (min-width:900px){#csFix{display:none}.cs-p3>span>span:not(.cs-av):not(.cs-dois){flex:0 0 100%}}@media (prefers-reduced-motion:reduce){#csFix,.cs-dif{transition:none;animation:none}}
.cs-p3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.cs-p3>span{display:flex;flex-wrap:wrap;align-items:center;gap:2px 6px;font-size:13px;color:var(--muted)}.cs-p3 b{flex-basis:100%;font-weight:600;font-size:14.5px;color:var(--ink);font-variant-numeric:tabular-nums}.cs-p3 .cs-av:not(.cs-dois){width:18px;height:18px;font-size:10.5px}
.cs-seg.cs-3{grid-template-columns:repeat(3,minmax(0,1fr))}.cs-seg.cs-3 label>span{font-size:14px;gap:5px;padding:0 4px}.cs-seg.cs-3 .cs-av:not(.cs-dois){width:19px;height:19px;font-size:11px}@media (max-width:400px){.cs-seg.cs-3 label>span{flex-direction:column;gap:3px;min-height:56px}}.cs-gr{grid-column:1/-1;display:flex;align-items:center;gap:8px;width:100%}.cs-gr h3{margin:0;font:600 16px/1.3 var(--body);flex:1}.cs-gr span{font-size:14.5px;font-weight:600;font-variant-numeric:tabular-nums}.cs-nt{margin-top:8px}.cs-fi{padding:0 14px 10px;font-size:13px;line-height:1.35;color:var(--muted)}#csFix b.neg{color:#ffb9b0}.ccbox .cs-de{font-size:13px;color:var(--muted)}.ed-grid .cs-seg label[hidden]{display:none}.cs-fil{grid-template-columns:.8fr 1.1fr 1.1fr 1fr!important}

.cs-seg{display:grid;grid-template-columns:1fr 1fr;gap:8px}.ed-grid .cs-seg label{display:block;position:relative}.cs-seg input{position:absolute;inset:0;opacity:0;width:100%;height:100%;margin:0}
.cs-seg label>span{display:flex;align-items:center;justify-content:center;gap:8px;min-height:44px;border:1px solid var(--line);border-radius:10px;font-size:15px;color:var(--ink)}.cs-seg input:checked+span{background:var(--accent-soft);border-color:var(--accent);font-weight:600}.cs-seg input:focus-visible+span{outline:2px solid var(--accent);outline-offset:2px}
.cs-passos{margin:0;padding-left:22px;display:flex;flex-direction:column;gap:12px;font-size:14.5px;line-height:1.45}.cs-passos b{display:block}.cs-cod{display:block;width:fit-content;margin:6px 0;padding:8px 16px;border-radius:10px;background:var(--imp-soft);color:var(--imp-tx);font:700 20px/1.2 var(--display);letter-spacing:.06em}
</style>`);
/* ---------- liga a casa já guardada neste aparelho ---------- */
if(CASA&&AUTH&&CASA.user===AUTH.user_id&&logado()){CASA_LIGADA=true;ligarCasa();casaRedesenha();}
else if(CASA){CASA=null;lsSet('casa',null);}
/* ao abrir: a casa sincroniza junto com as pessoais, sem esperar */
casaRodar();
if(!CASA_LIGADA)presoDoTopo();
