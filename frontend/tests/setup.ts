import '@testing-library/jest-dom'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// Keep DOM state isolated even when a test times out before its local cleanup runs.
afterEach(() => cleanup())
