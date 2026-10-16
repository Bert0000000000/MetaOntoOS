import { WebsitePage } from '../features/marketing/WebsitePage';
import { LoginPage } from '../features/auth/LoginPage';
import { Brand } from '../components/Brand';
import {useEffect} from 'react';

function PersonalSettingsRedirect(){useEffect(()=>{window.location.replace('/');},[]);return <main><p>返回工作台后，请打开 dsh 原生设置菜单 → Models 管理当前账号的模型配置。</p><a href="/">返回工作台</a></main>;}

export function App() {
  const path = window.location.pathname.replace(/\/$/, '');
  if (path === '/website/login') return <LoginPage />;
  if (path === '/website/ai-settings') return <PersonalSettingsRedirect />;
  if (path === '/website' || path === '') return <WebsitePage />;
  return <main className="not-found"><Brand /><h1>这个页面尚未存在。</h1><a className="button button-light" href="/website/">返回官网</a></main>;
}
