import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import './styles/tokens.css';
import './styles/global.css';
import './styles/website.css';
import './styles/login.css';
import './styles/motion.css';

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
