import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App, ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { AuthProvider } from './auth';
import { Root } from './root';
import { useAppearance } from './appearance';
import { appTheme, darkAppTheme } from './theme';
import './styles.css';
import './design.css';
import './workflows.css';
import './appearance.css';
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 20000, refetchOnWindowFocus: true } },
});
function Application() {
  const { resolved } = useAppearance();
  return (
    <ConfigProvider
      locale={zhCN}
      theme={resolved === 'dark' ? darkAppTheme : appTheme}
      button={{ autoInsertSpace: false }}
    >
      <App>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <BrowserRouter>
              <Root />
            </BrowserRouter>
          </AuthProvider>
        </QueryClientProvider>
      </App>
    </ConfigProvider>
  );
}
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Application />
  </React.StrictMode>,
);
