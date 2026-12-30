import '@fontsource/plus-jakarta-sans/latin-600.css';
import '@fontsource/roboto/latin-400.css';
import '@fontsource/roboto/latin-500.css';
import '@fontsource/roboto/latin-700.css';
import '@fontsource/red-hat-mono/latin-500.css';
import '@fontsource/noto-sans-kannada/kannada-400.css';
import '@fontsource/noto-sans-kannada/kannada-600.css';
import '@fontsource/material-symbols-outlined/400.css';
import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { Providers } from './lib';

createRoot(document.getElementById('root')!).render(<StrictMode><Providers><BrowserRouter><App /></BrowserRouter></Providers></StrictMode>);
