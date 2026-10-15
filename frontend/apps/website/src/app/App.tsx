import { WebsitePage } from '../features/marketing/WebsitePage';
import { LoginPage } from '../features/auth/LoginPage';
import { Brand } from '../components/Brand';
import {useEffect} from 'react';

function PersonalSettingsRedirect(){useEffect(()=>{window.location.replace('/#personal-settings');},[]);return <main><a href="/#personal-settings">打开个人配置</a></main>;}

export function App() {
  const path = window.location.pathname.replace(/\/$/, '');
  if (path === '/website/login') return <LoginPage />;
  if (path === '/website/ai-settings') return <PersonalSettingsRedirect />;
  if (path === '/website' || path === '') return <WebsitePage />;
  return <main className="not-found"><Brand /><h1>这个页面尚未存在。</h1><a className="button button-light" href="/website/">返回官网</a></main>;
}
