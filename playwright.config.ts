import { defineConfig } from 'playwright/test';

export default defineConfig({
  use: {
    screenshot: 'on',
    video: 'on',
  },
  reporter: [
    ['list'],
    ['./src/utils/CustomReporter'],
    ['html', { open: 'always' }],
  ],
});
