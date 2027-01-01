import { provideBrowserGlobalErrorListeners } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';

try {
  await bootstrapApplication(App, { providers: [provideBrowserGlobalErrorListeners()] });
} catch (error) {
  console.error('The app failed to start', error);
}
