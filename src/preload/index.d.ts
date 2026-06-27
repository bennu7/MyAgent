declare global {
  interface Window {
    api: typeof import('./index').api
  }
}

export {}
