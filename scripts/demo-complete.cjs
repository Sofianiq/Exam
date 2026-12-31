// يُنفَّذ داخل المتصفح (الوضع التجريبي): يكمل بيانات السنة الحالية لكل الصفوف (الفصلان، والاعتماد، والدور الثاني، والجنس)
// بقيم ثابتة في كل تشغيل، ليُختبر ما لا يعمل إلا على سنة مكتملة: القوائم الرسمية والنتيجة السنوية.
// size: أقل عدد طلبة في كل صف (تُضاف أسماء تجريبية). يعيد عدد الطلبة.
module.exports = `(size) => {
  const db = JSON.parse(localStorage.getItem('exam.demo.db'))
  const y = db.settings.current_year_id
  let seed = 7
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
  const pick = (a) => a[Math.floor(rnd() * a.length)]
  const M = ['أحمد', 'علي', 'حسين', 'إبراهيم', 'مصطفى', 'كرار', 'يوسف', 'سجاد', 'آدم', 'حيدر']
  const F = ['فاطمة', 'زينب', 'مريم', 'هدى', 'آية', 'سارة', 'رقية', 'إسراء', 'شهد', 'نبأ']
  const L = ['عبد الحسين جاسم الخفاجي', 'محمد كاظم الساعدي', 'عباس فاضل العبيدي', 'خالد إسماعيل الجبوري', 'رحيم مهدي الموسوي', 'سعد هادي الدليمي', 'كريم ناصر الربيعي', 'حميد صالح التميمي']
  const inClass = (k) => (x) => x.year_id === y && [x.department_id, x.stage, x.shift].join('|') === k
  for (const k of new Set(db.students.filter((x) => x.year_id === y).map((x) => [x.department_id, x.stage, x.shift].join('|')))) {
    const cls = db.students.filter(inClass(k))
    for (let i = cls.length; i < size; i++) {
      const st = { ...cls[0], id: 'x-' + k + i, seq: i + 1, verify_code: 'x' + k + i, status: 'active', student_no: null, full_name: pick(rnd() < 0.5 ? M : F) + ' ' + pick(M) + ' ' + pick(L) + ' ' + (i + 1) }
      db.students.push(st)
      cls.push(st)
    }
    for (const st of cls) st.gender = F.includes(st.full_name.split(' ')[0]) ? 'female' : 'male'
    for (const t of [1, 2]) {
      const other = db.subjects.filter(inClass(k))
      if (!other.some((x) => x.term === t)) for (const s of other) db.subjects.push({ ...s, id: s.id + '-t' + t, term: t, name: s.name + ' (' + t + ')' })
    }
    const subs = db.subjects.filter(inClass(k))
    for (const s of subs) Object.assign(s, { status: 'approved', r2_status: 'approved', cw_status: 'approved', units: s.units ?? 3 })
    cls.forEach((st, i) => {
      // معظمهم ناجح، وواحد من كل عشرة محمل بمادة، وواحد راسب في أربع مواد، وواحد غائب عن الفصل الثاني كله
      const weak = i % 10 === 4 ? 1 : i === 7 ? 4 : 0
      subs.forEach((s, j) => {
        let g = db.grades.find((x) => x.subject_id === s.id && x.student_id === st.id)
        if (!g) db.grades.push((g = { subject_id: s.id, student_id: st.id, note: null, updated_at: new Date().toISOString(), updated_by: null }))
        if (g.kept_year) return // مستوفاة من سنة سابقة: درجتها محسومة ولا تُدخل
        const gone = i === 3 && s.term === 2
        const f = j < weak ? 0.35 : 0.58 + rnd() * 0.38
        const again = j >= weak && rnd() < 0.05
        const v = (max, r = f) => (max && !gone ? Math.round(max * r) : null)
        const second = !gone && (j < weak || again)
        Object.assign(g, { special: gone ? 'absent' : null, r2_special: gone ? 'absent' : null, decision: null, r2_decision: null, final_override: null, cw_theory: v(s.coursework_max - s.cw_practical_max), cw_practical: v(s.cw_practical_max), final_practical: v(s.practical_max, again ? 0.2 : f), final_theory: v(s.final_max, again ? 0.2 : f), r2_final_practical: second ? v(s.practical_max) : null, r2_final_theory: second ? v(s.final_max) : null })
      })
    })
  }
  localStorage.setItem('exam.demo.db', JSON.stringify(db))
  return db.students.filter((x) => x.year_id === y && x.status === 'active').length
}`
