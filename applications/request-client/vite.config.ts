/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { createOAuthLoginMiddleware } from './server/oauthLogin.ts'
import { createProxyMiddleware } from './server/proxy.ts'
import { createSuiteMiddleware, initSuiteFromConfig } from './server/suite.ts'

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'request-suite',
      configureServer(server) {
        void initSuiteFromConfig()
        server.middlewares.use(createSuiteMiddleware())
      },
      configurePreviewServer(server) {
        void initSuiteFromConfig()
        server.middlewares.use(createSuiteMiddleware())
      },
    },
    {
      name: 'request-proxy',
      configureServer(server) {
        server.middlewares.use(createOAuthLoginMiddleware())
        server.middlewares.use(createProxyMiddleware())
      },
      configurePreviewServer(server) {
        server.middlewares.use(createOAuthLoginMiddleware())
        server.middlewares.use(createProxyMiddleware())
      },
    },
  ],
  test: {
    environment: 'node',
  },
})