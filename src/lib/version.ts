// رقم إصدار النظام الظاهر للمستخدمين. مصدره الوحيد «version» في package.json، ويضعه vite.config.ts عند البناء.
// الجزء الأول رقم إصدار قاعدة البيانات التي كُتبت لها الواجهة (SCHEMA_VERSION)، والثاني يزيد مع كل تحديث للواجهة وحدها:
// 16.0 ثم 16.1 … ومتى احتاج تحديثٌ إلى تشغيل schema.sql صار 17.0. ويمنع اختبارٌ أن يختلف الجزء الأول عن قاعدة البيانات.
declare const __APP_VERSION__: string

export const APP_VERSION: string = __APP_VERSION__

/** «16.0» لا «16.0.0»: الجزء الثالث يظهر فقط إن وُجد (إصلاح عاجل) */
export const shortVersion = (v: string) => v.replace(/^(\d+\.\d+)\.0$/, '$1')
