import type { SquireApi } from './api'

declare global {
  interface Window {
    squire: SquireApi
  }
}

export {}
