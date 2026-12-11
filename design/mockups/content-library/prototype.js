const modal=document.querySelector('.modal-backdrop');
const toast=document.querySelector('.toast');
let toastTimer;
let activeFilter='all';
let searchTerm='';
function showToast(message){if(!toast)return;toast.textContent=message;toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('show'),3200)}
function applyFilters(){
  document.querySelectorAll('[data-status]').forEach(item=>{
    const statusMatch=activeFilter==='all'||item.dataset.status===activeFilter;
    const textMatch=!searchTerm||item.textContent.toLocaleLowerCase('fr').includes(searchTerm);
    item.hidden=!(statusMatch&&textMatch);
  });
}
document.querySelectorAll('[data-open-modal]').forEach(button=>button.addEventListener('click',()=>{modal?.classList.add('open');modal?.setAttribute('aria-hidden','false');modal?.querySelector('input')?.focus()}));
document.querySelectorAll('[data-close-modal]').forEach(button=>button.addEventListener('click',()=>{modal?.classList.remove('open');modal?.setAttribute('aria-hidden','true')}));
modal?.addEventListener('click',event=>{if(event.target===modal){modal.classList.remove('open');modal.setAttribute('aria-hidden','true')}});
document.addEventListener('keydown',event=>{if(event.key==='Escape'){modal?.classList.remove('open');modal?.setAttribute('aria-hidden','true')}});
document.querySelectorAll('.filter-btn').forEach(button=>button.addEventListener('click',()=>{
  document.querySelectorAll('.filter-btn').forEach(item=>item.classList.remove('active'));
  button.classList.add('active');
  activeFilter=button.dataset.filter||'all';
  applyFilters();
}));
const search=document.querySelector('[data-search]');
search?.addEventListener('input',()=>{
  searchTerm=search.value.trim().toLocaleLowerCase('fr');
  applyFilters();
});
document.querySelectorAll('[data-demo-form]').forEach(form=>form.addEventListener('submit',event=>{
  event.preventDefault();
  const title=form.querySelector('[name="title"]')?.value.trim();
  if(!title)return;
  modal?.classList.remove('open');modal?.setAttribute('aria-hidden','true');form.reset();
  showToast('« '+title+' » : aperçu de création uniquement. Rien n’a été enregistré.');
}));
document.querySelectorAll('[data-studio-select]').forEach(item=>item.addEventListener('click',()=>{
  document.querySelectorAll('[data-studio-select]').forEach(row=>row.classList.remove('selected'));
  item.classList.add('selected');
  const title=item.dataset.title||'Contenu sélectionné';
  const copy=item.dataset.copy||'Texte de démonstration';
  const type=item.dataset.type||'IMAGE · STATUT';
  const date=item.dataset.date||'BROUILLON';
  const posterTitle=document.querySelector('[data-preview-title]');
  const previewCopy=document.querySelector('[data-preview-copy]');
  const previewType=document.querySelector('[data-preview-type]');
  const previewDate=document.querySelector('[data-preview-date]');
  const inspectorTitle=document.querySelector('[data-preview-heading]');
  if(posterTitle)posterTitle.textContent=title;
  if(previewCopy)previewCopy.textContent=copy;
  if(previewType)previewType.textContent=type;
  if(previewDate)previewDate.textContent=date;
  if(inspectorTitle)inspectorTitle.textContent=title;
}));
