// مُستخرج من الوضع التجريبي بسكربت scripts/visual/mockup-data.cjs — لا بيانات مختلقة
window.DATA = {
 "capturedFrom": "http://localhost:4173/",
 "login": {
  "accounts": [
   {
    "role": "مدير النظام",
    "hint": "كل الصلاحيات"
   },
   {
    "role": "العميد",
    "hint": "كل الأقسام"
   },
   {
    "role": "معاون العميد",
    "hint": "فتح وغلق الإدخال"
   },
   {
    "role": "اللجنة الامتحانية",
    "hint": "تدقيق واعتماد"
   },
   {
    "role": "مقرر القسم",
    "hint": "قسم صحة المجتمع"
   },
   {
    "role": "تدريسي",
    "hint": "إدخال درجات مواده"
   }
  ]
 },
 "dashboard": {
  "user": {
   "name": "خالد عبد الرحمن السامرائي",
   "title": "أ.د.",
   "role": "dean"
  },
  "topbar": "السنة الدراسية⁦2025 - 2026⁩⁦2026 - 2027⁩إدخال الدرجات مفتوحخأ.د. خالد عبد الرحمن السامرائيالعميد",
  "year": "2026-2027",
  "years": [
   "2025-2026",
   "2026-2027"
  ],
  "entryOpen": true,
  "college": "كلية التقنيات الصحية والطبية",
  "university": "جامعة السراج الأهلية",
  "stats": [
   {
    "label": "الأقسام العلمية",
    "value": "5",
    "hint": ""
   },
   {
    "label": "المواد الدراسية",
    "value": "31",
    "hint": ""
   },
   {
    "label": "الطلبة",
    "value": "80",
    "hint": ""
   },
   {
    "label": "نسبة إنجاز الإدخال",
    "value": "51.3%",
    "hint": ""
   },
   {
    "label": "بانتظار التدقيق",
    "value": "2",
    "hint": ""
   },
   {
    "label": "قوائم معتمدة",
    "value": "11",
    "hint": "من أصل 31"
   }
  ],
  "departments": [
   {
    "id": "d-ans",
    "name": "تقنيات التخدير",
    "badges": [
     "5 مادة",
     "1 بانتظار التدقيق",
     "1 معتمدة"
    ],
    "percent": "70%",
    "status": {
     "draft": 3,
     "submitted": 1,
     "returned": 0,
     "approved": 1
    },
    "stages": 4,
    "code": "ANS"
   },
   {
    "id": "d-rad",
    "name": "تقنيات الأشعة والسونار",
    "badges": [
     "11 مادة",
     "1 بانتظار التدقيق",
     "1 معادة",
     "2 معتمدة"
    ],
    "percent": "42%",
    "status": {
     "draft": 7,
     "submitted": 1,
     "returned": 1,
     "approved": 2
    },
    "stages": 4,
    "code": "RAD"
   },
   {
    "id": "d-den",
    "name": "تقنيات صناعة الأسنان",
    "badges": [
     "0 مادة",
     "0 معتمدة"
    ],
    "percent": "0%",
    "status": null,
    "stages": 4,
    "code": "DEN"
   },
   {
    "id": "d-cht",
    "name": "تقنيات صحة المجتمع",
    "badges": [
     "15 مادة",
     "8 معتمدة"
    ],
    "percent": "53%",
    "status": {
     "draft": 7,
     "submitted": 0,
     "returned": 0,
     "approved": 8
    },
    "stages": 4,
    "code": "CHT"
   },
   {
    "id": "d-cos",
    "name": "تقنيات التجميل والليزر",
    "badges": [
     "0 مادة",
     "0 معتمدة"
    ],
    "percent": "0%",
    "status": null,
    "stages": 4,
    "code": "COS"
   }
  ],
  "subjectsByStatus": {
   "approved": 11,
   "submitted": 2,
   "returned": 1,
   "draft": 17
  },
  "subjectsTotal": 31,
  "attention": {
   "subtitle": "14 مادة لم يبدأ إدخال درجاتها بعد",
   "items": [
    {
     "name": "تقنيات التصوير الشعاعي للأطراف السفلى",
     "dept": "تقنيات الأشعة والسونار",
     "status": "بانتظار التدقيق"
    },
    {
     "name": "التشريح البشري",
     "dept": "تقنيات التخدير",
     "status": "بانتظار التدقيق"
    },
    {
     "name": "أجهزة الأشعة التقليدية",
     "dept": "تقنيات الأشعة والسونار",
     "status": "معادة للتعديل"
    }
   ]
  },
  "activity": [
   "تسجيل دخول16‏/12‏/2026، 10:00 صخالد عبد الرحمن السامرائي — تسجيل دخول",
   "اعتماد قائمة16‏/12‏/2026، 05:00 صسارة نبيل العاني — علم التغذية 1 — اعتماد",
   "اعتماد قائمة16‏/12‏/2026، 05:00 صسارة نبيل العاني — مبادئ التخدير — اعتماد",
   "اعتماد قائمة16‏/12‏/2026، 05:00 صسارة نبيل العاني — الفيزياء الشعاعية — اعتماد",
   "اعتماد قائمة16‏/12‏/2026، 04:40 صسارة نبيل العاني — امراض انتقالية 1 — اعتماد",
   "اعتماد قائمة16‏/12‏/2026، 04:40 صسارة نبيل العاني — التشريح الشعاعي للصدر والبطن — اعتماد",
   "اعتماد قائمة16‏/12‏/2026، 04:20 صسارة نبيل العاني — علم الدوائيات 1 — اعتماد",
   "اعتماد قائمة16‏/12‏/2026، 04:00 صسارة نبيل العاني — علم الوبائيات 1 — اعتماد"
  ],
  "announcements": [
   {
    "title": "موعد تسليم درجات السعي الفصلي",
    "body": "يرجى من السادة التدريسيين إكمال إدخال درجات السعي الفصلي وإرسال القوائم إلى اللجنة الامتحانية قبل نهاية الأسبوع الحالي، إذ سيُغلق الإدخال بعدها.",
    "level": "important",
    "pinned": true,
    "author": "أ.د. خالد عبد الرحمن السامرائي",
    "at": "2026-12-16T01:00:00.000Z",
    "department": null,
    "audience": "all"
   },
   {
    "title": "اجتماع اللجنة الامتحانية لقسم صحة المجتمع",
    "body": "يُعقد اجتماع لتدريسيي القسم يوم الأحد الساعة العاشرة صباحاً في قاعة القسم لمناقشة نتائج الفصل الأول.",
    "level": "info",
    "pinned": false,
    "author": "م.م. حسين كاظم الزبيدي",
    "at": "2026-12-16T05:00:00.000Z",
    "department": "تقنيات صحة المجتمع",
    "audience": "teachers"
   }
  ],
  "backup": true,
  "audit": [
   {
    "action": "auth.login",
    "at": "2026-12-16T07:00:00.000Z",
    "user": "خالد عبد الرحمن السامرائي",
    "summary": "تسجيل دخول",
    "label": "تسجيل دخول"
   },
   {
    "action": "subject.approved",
    "at": "2026-12-16T02:00:00.000Z",
    "user": "سارة نبيل العاني",
    "summary": "علم التغذية 1 — اعتماد",
    "label": "اعتماد قائمة"
   },
   {
    "action": "subject.approved",
    "at": "2026-12-16T02:00:00.000Z",
    "user": "سارة نبيل العاني",
    "summary": "مبادئ التخدير — اعتماد",
    "label": "اعتماد قائمة"
   },
   {
    "action": "subject.approved",
    "at": "2026-12-16T02:00:00.000Z",
    "user": "سارة نبيل العاني",
    "summary": "الفيزياء الشعاعية — اعتماد",
    "label": "اعتماد قائمة"
   },
   {
    "action": "subject.approved",
    "at": "2026-12-16T01:40:00.000Z",
    "user": "سارة نبيل العاني",
    "summary": "امراض انتقالية 1 — اعتماد",
    "label": "اعتماد قائمة"
   },
   {
    "action": "subject.approved",
    "at": "2026-12-16T01:40:00.000Z",
    "user": "سارة نبيل العاني",
    "summary": "التشريح الشعاعي للصدر والبطن — اعتماد",
    "label": "اعتماد قائمة"
   },
   {
    "action": "subject.approved",
    "at": "2026-12-16T01:20:00.000Z",
    "user": "سارة نبيل العاني",
    "summary": "علم الدوائيات 1 — اعتماد",
    "label": "اعتماد قائمة"
   },
   {
    "action": "subject.approved",
    "at": "2026-12-16T01:00:00.000Z",
    "user": "سارة نبيل العاني",
    "summary": "علم الوبائيات 1 — اعتماد",
    "label": "اعتماد قائمة"
   }
  ],
  "navCounts": {
   "review": "2",
   "appeals": "1",
   "announcements": "2"
  },
  "nav": [
   {
    "label": "لوحة المتابعة",
    "href": "#/",
    "badge": ""
   },
   {
    "label": "الإعلانات",
    "href": "#/announcements",
    "badge": "2"
   },
   {
    "label": "الدور الثاني",
    "href": "#/round2",
    "badge": ""
   },
   {
    "section": "الأقسام والنتائج"
   },
   {
    "label": "الأقسام العلمية",
    "href": "#/departments",
    "badge": ""
   },
   {
    "label": "التدقيق والاعتماد",
    "href": "#/review",
    "badge": "2"
   },
   {
    "label": "النتائج",
    "href": "#/results",
    "badge": ""
   },
   {
    "label": "الطلبة المحمّلون",
    "href": "#/carried",
    "badge": ""
   },
   {
    "label": "طلبات إعادة النظر",
    "href": "#/appeals",
    "badge": "1"
   },
   {
    "label": "البحث عن طالب",
    "href": "#/students",
    "badge": ""
   },
   {
    "section": "التقارير والتدقيق"
   },
   {
    "label": "تقرير الإنجاز",
    "href": "#/progress",
    "badge": ""
   },
   {
    "label": "إحصائيات اللجنة الامتحانية",
    "href": "#/statistics",
    "badge": ""
   },
   {
    "label": "فحص سلامة البيانات",
    "href": "#/health",
    "badge": ""
   },
   {
    "section": "البوابة والإدارة"
   },
   {
    "label": "بوابة الطلبة",
    "href": "#/portal",
    "badge": ""
   },
   {
    "label": "التحكم بالإدخال",
    "href": "#/control",
    "badge": ""
   },
   {
    "label": "المستخدمون",
    "href": "#/users",
    "badge": ""
   },
   {
    "label": "سجل العمليات",
    "href": "#/audit",
    "badge": ""
   },
   {
    "label": "الإعدادات",
    "href": "#/settings",
    "badge": ""
   }
  ]
 },
 "sheet": {
  "title": "الكيمياء الحياتية",
  "crumbs": [
   "موادي",
   "الفصل الأول"
  ],
  "subtitle": "تقنيات التخدير — المرحلة الأولى — صباحي — الفصل الأول|التدريسي: م.م. شهد مجيد التميمي",
  "distribution": [
   "السعي 40 (25+15)",
   "العملي النهائي 25",
   "النظري النهائي 35",
   "امتياز (90–100): 0",
   "جيد جداً (80–89): 0",
   "جيد (70–79): 3"
  ],
  "save": "محفوظ — 10:00 ص",
  "hint": "الصق عموداً من Excel مباشرة • «غ» غائب، «ح» محروم، «م» مؤجل • الأسهم وEnter للتنقل • Ctrl+S للحفظ",
  "head": [
   [
    {
     "text": "ت",
     "colSpan": 1,
     "rowSpan": 2
    },
    {
     "text": "اسم الطالب",
     "colSpan": 1,
     "rowSpan": 2
    },
    {
     "text": "السعي الفصلي (40%)",
     "colSpan": 3,
     "rowSpan": 1
    },
    {
     "text": "الامتحان النهائي (60%)",
     "colSpan": 3,
     "rowSpan": 1
    },
    {
     "text": "الدرجة النهائية(100)",
     "colSpan": 1,
     "rowSpan": 2
    },
    {
     "text": "التقدير",
     "colSpan": 1,
     "rowSpan": 2
    },
    {
     "text": "حالة خاصة",
     "colSpan": 1,
     "rowSpan": 2
    },
    {
     "text": "ملاحظات",
     "colSpan": 1,
     "rowSpan": 2
    }
   ],
   [
    {
     "text": "النظري(25)",
     "colSpan": 1,
     "rowSpan": 1
    },
    {
     "text": "العملي(15)",
     "colSpan": 1,
     "rowSpan": 1
    },
    {
     "text": "المجموع(40)",
     "colSpan": 1,
     "rowSpan": 1
    },
    {
     "text": "العملي(25)",
     "colSpan": 1,
     "rowSpan": 1
    },
    {
     "text": "النظري(35)",
     "colSpan": 1,
     "rowSpan": 1
    },
    {
     "text": "المجموع(60)",
     "colSpan": 1,
     "rowSpan": 1
    }
   ]
  ],
  "rows": [
   [
    {
     "v": "1",
     "input": false
    },
    {
     "v": "احمد قاسم قاسم سلمان",
     "input": false
    },
    {
     "v": "16",
     "input": true
    },
    {
     "v": "10",
     "input": true
    },
    {
     "v": "26 من 40",
     "input": false
    },
    {
     "v": "20",
     "input": true
    },
    {
     "v": "26",
     "input": true
    },
    {
     "v": "46 من 60",
     "input": false
    },
    {
     "v": "72",
     "input": false
    },
    {
     "v": "جيد",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "2",
     "input": false
    },
    {
     "v": "باقر نوري فلاح كاظم",
     "input": false
    },
    {
     "v": "15",
     "input": true
    },
    {
     "v": "8",
     "input": true
    },
    {
     "v": "23 من 40",
     "input": false
    },
    {
     "v": "19",
     "input": true
    },
    {
     "v": "26",
     "input": true
    },
    {
     "v": "45 من 60",
     "input": false
    },
    {
     "v": "68",
     "input": false
    },
    {
     "v": "متوسط",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "3",
     "input": false
    },
    {
     "v": "بنين مجيد نبيل كريم",
     "input": false
    },
    {
     "v": "16",
     "input": true
    },
    {
     "v": "8",
     "input": true
    },
    {
     "v": "24 من 40",
     "input": false
    },
    {
     "v": "14",
     "input": true
    },
    {
     "v": "20",
     "input": true
    },
    {
     "v": "34 من 60",
     "input": false
    },
    {
     "v": "58",
     "input": false
    },
    {
     "v": "مقبول",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "4",
     "input": false
    },
    {
     "v": "حيدر عادل جبار رحيم",
     "input": false
    },
    {
     "v": "15",
     "input": true
    },
    {
     "v": "9",
     "input": true
    },
    {
     "v": "24 من 40",
     "input": false
    },
    {
     "v": "16",
     "input": true
    },
    {
     "v": "23",
     "input": true
    },
    {
     "v": "39 من 60",
     "input": false
    },
    {
     "v": "63",
     "input": false
    },
    {
     "v": "متوسط",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "5",
     "input": false
    },
    {
     "v": "دعاء لطيف خليل محسن",
     "input": false
    },
    {
     "v": "16",
     "input": true
    },
    {
     "v": "7",
     "input": true
    },
    {
     "v": "23 من 40",
     "input": false
    },
    {
     "v": "17",
     "input": true
    },
    {
     "v": "21",
     "input": true
    },
    {
     "v": "38 من 60",
     "input": false
    },
    {
     "v": "61",
     "input": false
    },
    {
     "v": "متوسط",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "6",
     "input": false
    },
    {
     "v": "رسل رعد عادل لطيف",
     "input": false
    },
    {
     "v": "19",
     "input": true
    },
    {
     "v": "11",
     "input": true
    },
    {
     "v": "30 من 40",
     "input": false
    },
    {
     "v": "16",
     "input": true
    },
    {
     "v": "24",
     "input": true
    },
    {
     "v": "40 من 60",
     "input": false
    },
    {
     "v": "70",
     "input": false
    },
    {
     "v": "جيد",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "7",
     "input": false
    },
    {
     "v": "رقية حميد فلاح فاضل",
     "input": false
    },
    {
     "v": "15",
     "input": true
    },
    {
     "v": "11",
     "input": true
    },
    {
     "v": "26 من 40",
     "input": false
    },
    {
     "v": "16",
     "input": true
    },
    {
     "v": "26",
     "input": true
    },
    {
     "v": "42 من 60",
     "input": false
    },
    {
     "v": "68",
     "input": false
    },
    {
     "v": "متوسط",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "8",
     "input": false
    },
    {
     "v": "زيد رزاق ستار ستار",
     "input": false
    },
    {
     "v": "16",
     "input": true
    },
    {
     "v": "9",
     "input": true
    },
    {
     "v": "25 من 40",
     "input": false
    },
    {
     "v": "20",
     "input": true
    },
    {
     "v": "22",
     "input": true
    },
    {
     "v": "42 من 60",
     "input": false
    },
    {
     "v": "67",
     "input": false
    },
    {
     "v": "متوسط",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "9",
     "input": false
    },
    {
     "v": "زينب كريم جواد سلمان",
     "input": false
    },
    {
     "v": "17",
     "input": true
    },
    {
     "v": "9",
     "input": true
    },
    {
     "v": "26 من 40",
     "input": false
    },
    {
     "v": "18",
     "input": true
    },
    {
     "v": "26",
     "input": true
    },
    {
     "v": "44 من 60",
     "input": false
    },
    {
     "v": "70",
     "input": false
    },
    {
     "v": "جيد",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "10",
     "input": false
    },
    {
     "v": "سارة خليل سعد كريم",
     "input": false
    },
    {
     "v": "14",
     "input": true
    },
    {
     "v": "7",
     "input": true
    },
    {
     "v": "21 من 40",
     "input": false
    },
    {
     "v": "12",
     "input": true
    },
    {
     "v": "21",
     "input": true
    },
    {
     "v": "33 من 60",
     "input": false
    },
    {
     "v": "54",
     "input": false
    },
    {
     "v": "مقبول",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "11",
     "input": false
    },
    {
     "v": "شهد مجيد قاسم فلاح",
     "input": false
    },
    {
     "v": "20",
     "input": true
    },
    {
     "v": "10",
     "input": true
    },
    {
     "v": "30 من 40",
     "input": false
    },
    {
     "v": "17",
     "input": true
    },
    {
     "v": "22",
     "input": true
    },
    {
     "v": "39 من 60",
     "input": false
    },
    {
     "v": "69",
     "input": false
    },
    {
     "v": "متوسط",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "12",
     "input": false
    },
    {
     "v": "عبد الله عدنان سعد محسن",
     "input": false
    },
    {
     "v": "13",
     "input": true
    },
    {
     "v": "6",
     "input": true
    },
    {
     "v": "19 من 40",
     "input": false
    },
    {
     "v": "10",
     "input": true
    },
    {
     "v": "17",
     "input": true
    },
    {
     "v": "27 من 60",
     "input": false
    },
    {
     "v": "46",
     "input": false
    },
    {
     "v": "ضعيف",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "13",
     "input": false
    },
    {
     "v": "عبد الله فلاح ناصر جواد",
     "input": false
    },
    {
     "v": "12",
     "input": true
    },
    {
     "v": "7",
     "input": true
    },
    {
     "v": "19 من 40",
     "input": false
    },
    {
     "v": "9",
     "input": true
    },
    {
     "v": "14",
     "input": true
    },
    {
     "v": "23 من 60",
     "input": false
    },
    {
     "v": "42",
     "input": false
    },
    {
     "v": "ضعيف",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "14",
     "input": false
    },
    {
     "v": "عمر فاضل فلاح رزاق",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 40",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 60",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "15",
     "input": false
    },
    {
     "v": "كرار رحيم مجيد ماجد",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 40",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 60",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "16",
     "input": false
    },
    {
     "v": "كرار رعد سعد نوري",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 40",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 60",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "17",
     "input": false
    },
    {
     "v": "ليث جاسم محسن قاسم",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 40",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 60",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "18",
     "input": false
    },
    {
     "v": "ليث رحيم ماجد جاسم",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 40",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 60",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "19",
     "input": false
    },
    {
     "v": "ليث سلمان شاكر حميد",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 40",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 60",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "20",
     "input": false
    },
    {
     "v": "ليث قاسم نبيل عدنان",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 40",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 60",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "21",
     "input": false
    },
    {
     "v": "مريم عبد الكريم شاكر كريم",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 40",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 60",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "22",
     "input": false
    },
    {
     "v": "ملاك جواد رعد ناصر",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 40",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 60",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "23",
     "input": false
    },
    {
     "v": "نور عادل سعد كاظم",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 40",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 60",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "24",
     "input": false
    },
    {
     "v": "هبة شاكر سعد فلاح",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 40",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 60",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "25",
     "input": false
    },
    {
     "v": "يوسف شاكر حميد رزاق",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 40",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 60",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ],
   [
    {
     "v": "26",
     "input": false
    },
    {
     "v": "يوسف طالب سلمان كريم",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 40",
     "input": false
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "",
     "input": true
    },
    {
     "v": "من 60",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "",
     "input": false
    },
    {
     "v": "—",
     "input": false
    },
    {
     "v": "",
     "input": true
    }
   ]
  ],
  "user": {
   "name": "شهد مجيد التميمي",
   "title": "م.م.",
   "role": "teacher",
   "username": "ans02"
  },
  "teaching": [
   {
    "name": "التشريح البشري",
    "meta": "الأولى · صباحي · الفصل الأول",
    "active": false
   },
   {
    "name": "الكيمياء الحياتية",
    "meta": "الأولى · صباحي · الفصل الأول",
    "active": true
   }
  ],
  "teachingDepts": [
   "قسم تقنيات التخدير"
  ],
  "nav": [
   "لوحة المتابعة",
   "الإعلانات",
   "موادي الدراسية",
   "الدور الثاني"
  ],
  "navBadges": {
   "لوحة المتابعة": "",
   "الإعلانات": "1",
   "موادي الدراسية": "",
   "الدور الثاني": ""
  },
  "lastUpdated": "2026-12-15T07:00:00.000Z",
  "counts": {
   "students": 26,
   "entered": 13
  }
 }
}
