import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// iPhone 6s em diante (iOS 15.4) e Android com Chrome atualizado. Abaixo disso o celular não tem as janelas do cardápio.
export default defineConfig({ plugins: [react()], build: { target: ['safari15.4', 'chrome100', 'firefox100'] } });
