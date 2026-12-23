const ART={big:k=>'<span class="arch"><img src="scenes/'+k.slug+'.svg" width="300" height="400" alt=""></span>'};
document.querySelectorAll(".band").forEach(b=>{const r=b.querySelector(".row"),a=b.querySelector(".allb"),[p,n]=b.querySelectorAll("[data-go]");
const upd=()=>{p.disabled=r.scrollLeft<8;n.disabled=r.scrollLeft>r.scrollWidth-r.clientWidth-8};
b.addEventListener("click",e=>{const g=e.target.closest("[data-go]");if(g)r.scrollBy({left:+g.dataset.go*r.clientWidth*.8,behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"auto":"smooth"});
if(e.target===a){const o=b.classList.toggle("open");a.setAttribute("aria-expanded",o);a.textContent=o?"Show fewer":"Show all";upd()}});
r.addEventListener("scroll",upd,{passive:true});new ResizeObserver(upd).observe(r);upd()});