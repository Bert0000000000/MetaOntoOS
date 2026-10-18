import React,{useEffect,useRef} from 'react';
import {useBrand} from './brand-store';
import {brandAssetUrl,brandIconHref,brandWordmarkHref} from './brand-runtime.mjs';

export function BrandMark({size=18,className=''}:{size?:number;className?:string}){
  const brand=useBrand(),src=brandIconHref(brand);
  return <img className={('moo-brand-mark '+className).trim()} src={src} width={size} height={size} alt="" data-metaontoos-brand-mark={brand.iconSvg?'icon':'default-icon'}/>;
}

/** Official blank-session slot: replace the mark and render the configured headline group. */
export function HeroBrand({size=34,className=''}:{size?:number;className?:string}){
  const brand=useBrand(),ref=useRef<HTMLSpanElement>(null),wordmark=brandWordmarkHref(brand),icon=brandAssetUrl(brand.iconSvg)||brandIconHref(brand);
  useEffect(()=>{
    // The slot renderer inserts a [data-slot] wrapper between this span and
    // the official fish hitbox; the headline row is one level above that.
    const host=ref.current?.parentElement?.parentElement?.parentElement;
    if(!host)return;
    host.setAttribute('data-metaontoos-hero-host','true');
    return ()=>host.removeAttribute('data-metaontoos-hero-host');
  },[]);
  return <span ref={ref} className={('moo-hero-brand '+className).trim()} data-testid="metaontoos-hero-brand">
    {wordmark
      ? <img className="moo-hero-brand__wordmark" src={wordmark} alt={brand.platformName}/>
      : <img className="moo-hero-brand__icon" src={icon} width={size} height={size} alt=""/>}
    {brand.headline&&<span className="moo-hero-brand__headline">{brand.headline}</span>}
    {brand.badge&&<span className="moo-hero-brand__badge">{brand.badge}</span>}
  </span>;
}
