const chapters = [...document.querySelectorAll('section')];
const nav = document.querySelector('nav');
const progress = document.getElementById('progress');
const links = chapters.map(section => {
  const link = document.createElement('a');
  link.href = '#' + section.id;
  link.title = section.querySelector('.label').textContent;
  link.setAttribute('aria-label', link.title);
  nav.append(link);
  return link;
});
function updateChapter() {
  const index = chapters.findLastIndex(section => section.getBoundingClientRect().top <= innerHeight / 2);
  links.forEach((link, i) => {
    if (index === i) link.setAttribute('aria-current', 'step');
    else link.removeAttribute('aria-current');
  });
  progress.style.transform = 'scaleX(' + scrollY / Math.max(1, document.body.scrollHeight - innerHeight) + ')';
}
addEventListener('scroll', updateChapter, { passive: true });
addEventListener('resize', updateChapter);
updateChapter();

// Draw solely from the aggregate payload. Do not copy private report markup.
const canvas = document.querySelector('canvas');
function drawCard(data) {
  const ctx = canvas.getContext('2d');
  const green = '#8bffa3', cyan = '#67deec', faded = '#a1b6af', white = '#f1f5ed';
  const number = n => n.toLocaleString('en-US');
  const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  function rect(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  function text(value, x, y, size, color, max = 940) {
    ctx.font = 'bold ' + size + 'px Consolas, monospace';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y, max);
  }
  rect(0, 0, 1080, 1080, '#080e0e');
  for (let x = 16; x < 1080; x += 24) {
    for (let y = 16; y < 1080; y += 24) rect(x, y, 2, 2, '#1d302b');
  }
  text('>_ agent', 66, 105, 43, white);
  text('wrapped', 66 + ctx.measureText('>_ agent').width, 105, 43, green);
  text(String(data.year), 902, 105, 43, green);
  rect(66, 142, 948, 2, '#354d45');
  text(number(data.totalPrompts), 55, 332, 190, green);
  text(data.totalPrompts === 1 ? 'PROMPT SENT' : 'PROMPTS SENT', 70, 395, 36, white);
  const peak = data.monthlyPrompts[data.busiestMonth];
  data.monthlyPrompts.forEach((count, i) => {
    const color = i === data.busiestMonth ? green : '#427a68';
    const height = Math.ceil(count / peak * 11);
    const x = 70 + i * 80;
    for (let j = 0; j < height; j++) rect(x, 580 - 14 * j, 62, 10, color);
    text(months[i][0], x + 21, 636, 32, i === data.busiestMonth ? green : faded);
  });
  function item(x, y, label, value) {
    text(label, x, y, 27, faded);
    text(value, x, y + 61, 50, white, 440);
  }
  item(70, 714, 'SESSIONS', number(data.totalSessions));
  item(555, 714, 'ACTIVE DAYS', number(data.activeDays));
  item(70, 855, 'PEAK MONTH', months[data.busiestMonth]);
  item(555, 855, 'LONGEST STREAK', data.longestStreak + (data.longestStreak === 1 ? ' day' : ' days'));
  rect(66, 962, 948, 2, '#354d45');
  text('// AI AGENTS', 70, 1025, 29, cyan);
  text('[ compiled locally ]', 660, 1025, 29, faded);
}

drawCard(stats);
document.getElementById('download').addEventListener('click', () => {
  const message = document.getElementById('message');
  canvas.toBlob(blob => {
    if (!blob) {
      message.textContent = 'Could not generate a PNG. Try saving the card as an image.';
      return;
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'agent-wrapped-' + stats.year + '.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    message.textContent = 'PNG prepared without agent or workspace names.';
  }, 'image/png');
});
