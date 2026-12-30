import { APP_VERSION, shortVersion } from '../lib/version'

/** سطر الحقوق ورقم الإصدار تحته: في أسفل القائمة الجانبية وصفحة الدخول */
export function Copyright() {
  return (
    <>
      © {new Date().getFullYear()} — نظام إدارة اللجنة الامتحانية
      <br />
      <span data-app-version>
        الإصدار <bdi className="tabular-nums">{shortVersion(APP_VERSION)}</bdi>
      </span>
    </>
  )
}
