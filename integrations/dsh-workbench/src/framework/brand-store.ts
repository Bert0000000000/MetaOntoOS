import {useSyncExternalStore} from 'react';
import type {BrandSettings} from '../../../../frontend/packages/workbench/src/contracts/shared';
import {defaultBrand} from './brand-runtime.mjs';

let current:BrandSettings=defaultBrand;
const listeners=new Set<()=>void>();

export function getBrand():BrandSettings{return current;}

export function setBrand(value:Partial<BrandSettings>|null|undefined):void {
  current={...defaultBrand,...(value??{})};
  for(const listener of listeners)listener();
}

export function subscribeBrand(listener:()=>void):()=>void {
  listeners.add(listener);
  return ()=>listeners.delete(listener);
}

export function useBrand():BrandSettings {
  return useSyncExternalStore(subscribeBrand,getBrand,getBrand);
}
