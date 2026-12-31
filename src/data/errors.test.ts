import { describe, expect, it } from 'vitest'
import { isNetworkError, isSlowServer } from './backend'
import { translateError } from './supabaseBackend'

describe('ما يُقال عند تعذر الوصول إلى البيانات', () => {
  const kind = (e: unknown) => [isNetworkError(translateError(e)), isSlowServer(translateError(e))]
  it('يفرّق بين اتصال منقطع وخادم متأخر: لا يُلام إنترنت المستخدم على بطء الخادم', () => {
    expect(kind(new TypeError('Failed to fetch'))).toEqual([true, false])
    expect(kind(new TypeError('Load failed'))).toEqual([true, false])
    expect(kind({ message: 'canceling statement due to statement timeout', code: '57014' })).toEqual([true, true])
    expect(kind({ message: 'upstream request timeout' })).toEqual([true, true])
    expect(kind({ message: '', status: 504 })).toEqual([true, true])
    // الجلسة لم تصل لحظة ضعف الاتصال
    expect(kind({ message: 'permission denied for table grades', code: '42501' })).toEqual([true, false])
    expect(kind({ message: 'duplicate key value', code: '23505' })).toEqual([false, false])
  })
})
