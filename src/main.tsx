/**
 * ==========================================================================================
 *  MAIN: the app's starting point; loads the fonts and styles, then draws the app on the page
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. The font files load: Source Sans 3 (the whole app) and Inter (the sidebar only)
 *   2. The app's own styles, then the Mantine and table styles, load in order
 *   3. {@link App}: drawn into the page's root element
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// fonts: Source Sans 3 for the whole app, Inter for the sidebar only (Geist is still installed, unused)
import '@fontsource-variable/source-sans-3/index.css'
import '@fontsource-variable/inter/index.css'
import './index.css'
import '@mantine/core/styles.layer.css'
import '@mantine/dates/styles.layer.css'
import '@mantine/notifications/styles.layer.css'
import 'mantine-datatable/styles.layer.css'
import '@mantine/spotlight/styles.layer.css'
import App from './App.tsx'

import { AuthProvider } from './auth/authContext.tsx'
import { BrowserRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'
import { queryClient } from './api/queryClient'

import { AppThemeProvider } from './theme/appThemeProvider'
import { RolesProvider } from './pages/administration/roles/rolesProvider'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppThemeProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthProvider>
            <RolesProvider>
              <App />
            </RolesProvider>
          </AuthProvider>
        </BrowserRouter>
        {import.meta.env.DEV && <ReactQueryDevtools initialIsOpen={false} />}
      </QueryClientProvider>
    </AppThemeProvider>
  </StrictMode>
)