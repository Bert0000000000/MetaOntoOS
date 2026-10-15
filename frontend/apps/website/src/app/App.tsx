import { WebsitePage } from '../features/marketing/WebsitePage';
import { LoginPage } from '../features/auth/LoginPage';
import { Brand } from '../components/Brand';
import { PersonalAiPage } from '../features/personal-ai/PersonalAiPage';
import '../features/personal-ai/personal-ai.css';

export function App() {
  const path = window.location.pathname.replace(/\/$/, '');
  if (path === '/website/login') return <LoginPage />;
  if (path === '/website/ai-settings') return <PersonalAiPage />;
  if (path === '/website' || path === '') return <WebsitePage />;
  return <main className="not-found"><Brand /><h1>这个页面尚未存在。</h1><a className="button button-light" href="/website/">返回官网</a></main>;
}
