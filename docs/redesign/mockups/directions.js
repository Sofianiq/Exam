// مواصفات الاتجاهات الثلاثة للمرحلة 1: الاسم والفكرة والخطوط والألوان (الوضعان).
// القيم نفسها تُستعمل في النماذج وفي لوحات العرض؛ وكل لون نصي فُحص بنسبة تباين ≥ 4.5 على خلفيتيه.
window.DIRECTIONS = {
  sijill: {
    name: 'السجلّ',
    latin: 'Al-Sijill · The Register',
    idea: 'أداة رسمية دقيقة كأن مطبعة وثائق عريقة صمّمت أداة مالية حديثة: ورق دافئ للخلفية، وسطح أبيض نقي للوثائق (الجداول وأوراق الدرجات) فقط، وحبر أخضر مسودّ للنص، والأخضر للأفعال والحالة النشطة وحدها، والذهبي خيط رفيع والختم. خطوط فاصلة ومسافات بيضاء بدل الصناديق.',
    fonts: [
      { role: 'العناوين والأرقام الكبيرة', family: 'Markazi Text', weights: '500 · 600', sample: 'لوحة المتابعة 51.3%' },
      { role: 'الواجهة والجداول', family: 'IBM Plex Sans Arabic', weights: '400 · 500 · 600', sample: 'أُدخلت درجات 13 من 26 طالباً' },
      { role: 'الرموز والأرقام الجامعية', family: 'IBM Plex Mono', weights: '400 · 500', sample: 'ans02 · 2026–2027' },
    ],
    light: {
      paper: '#F4F1E8', paper2: '#ECE7D9', surface: '#FFFFFF', rule: '#DED7C6', ruleStrong: '#C3B9A2',
      ink: '#14211A', ink2: '#475349', ink3: '#5F6B62',
      primary: '#0D5B3D', onPrimary: '#FFFFFF', primaryWash: '#E2EDE6',
      gold: '#A98234', goldInk: '#7A5B1C',
      approved: '#1E6B46', submitted: '#2D5B9A', returned: '#985A0A', draft: '#5E6660', fail: '#A42A1F', pending: '#6A4B8F',
      dAns: '#3D6E8C', dRad: '#765B97', dDen: '#9C6538', dCht: '#4C7B4E', dCos: '#A35D79',
    },
    dark: {
      paper: '#0E1512', paper2: '#121B17', surface: '#151E1A', rule: '#26322C', ruleStrong: '#3A4A41',
      ink: '#ECE7DA', ink2: '#B9BDB2', ink3: '#959C92',
      primary: '#79C79C', onPrimary: '#0B1A12', primaryWash: '#1B2F25',
      gold: '#B99A55', goldInk: '#D3B56E',
      approved: '#6FCB97', submitted: '#8FB0E6', returned: '#E2A24B', draft: '#A3AAA0', fail: '#EC8577', pending: '#B79BE0',
      dAns: '#7FB0CF', dRad: '#B49BD6', dDen: '#D9A177', dCht: '#8FC58F', dCos: '#DE9DB8',
    },
    swatches: [
      ['paper', 'الورق'], ['surface', 'سطح الوثيقة'], ['ink', 'الحبر'], ['ink3', 'حبر ثالث'], ['rule', 'الخط الفاصل'], ['primary', 'الفعل'], ['gold', 'الخيط الذهبي'],
      ['approved', 'معتمدة · ناجح'], ['submitted', 'بانتظار التدقيق'], ['returned', 'معادة · مكمل'], ['fail', 'راسب'], ['pending', 'بانتظار القرار'],
      ['dAns', 'التخدير'], ['dRad', 'الأشعة'], ['dDen', 'الأسنان'], ['dCht', 'صحة المجتمع'], ['dCos', 'التجميل'],
    ],
  },
  diwan: {
    name: 'الديوان',
    latin: 'Al-Diwan · The Chancery',
    idea: 'هوية الختم نفسها ممتدة إلى المكان: حقل أخضر عميق وزخرفة هندسية إسلامية (الخاتم الثماني) بخيوط ذهبية رفيعة، وعناوين بالخط الكوفي الهندسي، وتنقّل أفقي في الأعلى بدل الشريط الجانبي، وإطارات مزدوجة كهوامش المخطوطات؛ أما مساحات العمل فعاجية صافية. جرأته في الهوية والاحتفاء بالمكان.',
    fonts: [
      { role: 'العناوين', family: 'Reem Kufi', weights: '500 · 600', sample: 'لوحة المتابعة' },
      { role: 'الواجهة والجداول', family: 'Readex Pro', weights: '400 · 500 · 600', sample: 'أُدخلت درجات 13 من 26 طالباً' },
      { role: 'الرموز', family: 'IBM Plex Mono', weights: '400', sample: 'ans02 · 2026–2027' },
    ],
    light: {
      field: '#0B3A2B', field2: '#104A37', fieldInk: '#F3EBD6', fieldInk2: '#C9D3C8', goldField: '#D6B46A',
      paper: '#F6F1E4', paper2: '#EFE7D5', surface: '#FFFCF5', rule: '#DCCFB2', ruleStrong: '#C2B08B',
      ink: '#1C241F', ink2: '#48534C', ink3: '#5E6861',
      primary: '#0B6A49', onPrimary: '#FFFCF5', primaryWash: '#E1EEE5',
      gold: '#B0873A', goldInk: '#7A5A1D',
      approved: '#1E6E47', submitted: '#24508E', returned: '#9B5D0C', draft: '#646A65', fail: '#A2281D', pending: '#6A4A8E',
      dAns: '#2F5E8E', dRad: '#6D4D90', dDen: '#A15C35', dCht: '#2F7A55', dCos: '#9A4560',
    },
    dark: {
      field: '#06201A', field2: '#0A2B21', fieldInk: '#F0E7D0', fieldInk2: '#B8C4B7', goldField: '#D2B064',
      paper: '#09140F', paper2: '#0D1A14', surface: '#0F1E18', rule: '#23382E', ruleStrong: '#35523F',
      ink: '#F0E8D4', ink2: '#C3C6B8', ink3: '#9AA294',
      primary: '#6CC596', onPrimary: '#06180F', primaryWash: '#173326',
      gold: '#C8A35A', goldInk: '#D9BA72',
      approved: '#74CE9B', submitted: '#8FB2EA', returned: '#E6A653', draft: '#A7ADA4', fail: '#EE8A7C', pending: '#BCA0E3',
      dAns: '#86B3DE', dRad: '#B79CDB', dDen: '#DDA27D', dCht: '#86CDA4', dCos: '#E29AB2',
    },
    swatches: [
      ['field', 'الحقل'], ['paper', 'العاج'], ['surface', 'سطح العمل'], ['ink', 'الحبر'], ['ink3', 'حبر ثالث'], ['primary', 'الفعل'], ['gold', 'الذهبي'], ['goldField', 'ذهبي على الحقل'],
      ['approved', 'معتمدة · ناجح'], ['submitted', 'بانتظار التدقيق'], ['returned', 'معادة · مكمل'], ['fail', 'راسب'], ['pending', 'بانتظار القرار'],
      ['dAns', 'التخدير'], ['dRad', 'الأشعة'], ['dDen', 'الأسنان'], ['dCht', 'صحة المجتمع'], ['dCos', 'التجميل'],
    ],
  },
  mistara: {
    name: 'المِسطرة',
    latin: 'Al-Mistara · The Ruler',
    idea: 'المعلومة هي التصميم: حبر على أبيض، وشبكة صارمة بخطوط فاصلة قاطعة، وأرقام كبيرة جداً هي العنصر البصري الأول، وتسميات صغيرة، ولون إشارة واحد (أخضر) للفعل والتركيز، وزوايا مقتضبة (4px)، وأرقام الجداول بخط ثابت العرض. شريط أيقونات ضيق بدل القائمة الطويلة. جرأته في التقشّف وتباين الأحجام.',
    fonts: [
      { role: 'العناوين والأرقام الكبيرة والواجهة', family: 'Alexandria', weights: '400 · 500 · 600', sample: '51.3% إنجاز الإدخال' },
      { role: 'أرقام الجداول والرموز', family: 'IBM Plex Mono', weights: '400 · 500', sample: '16  10  26  20  26  46  72' },
    ],
    light: {
      paper: '#FAFAF8', paper2: '#F2F3F0', surface: '#FFFFFF', rule: '#E2E4E0', ruleStrong: '#121614',
      ink: '#101412', ink2: '#464C48', ink3: '#686F6A',
      primary: '#00704F', onPrimary: '#FFFFFF', primaryWash: '#E4F1EA',
      gold: '#9E7B32', goldInk: '#7A5B1C',
      approved: '#0F6B45', submitted: '#2C5794', returned: '#9A5B00', draft: '#6B706C', fail: '#B0281C', pending: '#5B4A86',
      dAns: '#3A6B8A', dRad: '#6F5A92', dDen: '#95603A', dCht: '#4D7A4F', dCos: '#9A5A74',
      rail: '#101412', railInk: '#9DA49F', railActive: '#FFFFFF',
    },
    dark: {
      paper: '#0C0E0D', paper2: '#111412', surface: '#121513', rule: '#262A27', ruleStrong: '#EEF0EC',
      ink: '#F1F3EF', ink2: '#B3B9B4', ink3: '#8E958F',
      primary: '#3CC48E', onPrimary: '#04130C', primaryWash: '#14281F',
      gold: '#BFA05C', goldInk: '#D1B46E',
      approved: '#5FD3A0', submitted: '#8DB0EA', returned: '#F0AE4E', draft: '#A2A8A3', fail: '#F08A7E', pending: '#B5A4E6',
      dAns: '#82B1D2', dRad: '#B6A1DA', dDen: '#D9A27C', dCht: '#92C893', dCos: '#DD9FBA',
      rail: '#060807', railInk: '#8E958F', railActive: '#F1F3EF',
    },
    swatches: [
      ['surface', 'الأبيض'], ['paper', 'الخلفية'], ['ink', 'الحبر'], ['ink3', 'حبر ثالث'], ['ruleStrong', 'الخط القاطع'], ['rail', 'شريط الأيقونات'], ['primary', 'لون الإشارة'],
      ['approved', 'معتمدة · ناجح'], ['submitted', 'بانتظار التدقيق'], ['returned', 'معادة · مكمل'], ['fail', 'راسب'], ['pending', 'بانتظار القرار'],
      ['dAns', 'التخدير'], ['dRad', 'الأشعة'], ['dDen', 'الأسنان'], ['dCht', 'صحة المجتمع'], ['dCos', 'التجميل'],
    ],
  },
}

/** يطبّق ألوان الاتجاه على :root حسب الوضع */
window.applyTokens = (key, theme) => {
  const t = window.DIRECTIONS[key][theme]
  for (const [k, v] of Object.entries(t)) document.documentElement.style.setProperty('--' + k.replace(/[A-Z0-9]/g, (m) => '-' + m.toLowerCase()), v)
}
