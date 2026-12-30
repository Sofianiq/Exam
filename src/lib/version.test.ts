import { describe, expect, it } from 'vitest'
import pkg from '../../package.json'
import lock from '../../package-lock.json'
import { SCHEMA_VERSION } from '../data/backend'
import { APP_VERSION, shortVersion } from './version'

describe('رقم الإصدار', () => {
  it('من package.json وحده، وجزؤه الأول إصدار قاعدة البيانات', () => {
    expect(APP_VERSION).toBe(pkg.version)
    expect(lock.version).toBe(pkg.version)
    expect(Number(APP_VERSION.split('.')[0])).toBe(SCHEMA_VERSION)
  })

  it('يظهر مختصراً ما لم يكن فيه إصلاح عاجل', () => {
    expect(shortVersion('16.0.0')).toBe('16.0')
    expect(shortVersion('16.10.0')).toBe('16.10')
    expect(shortVersion('16.1.2')).toBe('16.1.2')
  })
})
