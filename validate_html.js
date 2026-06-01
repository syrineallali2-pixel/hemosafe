const fs = require('fs');
const content = fs.readFileSync('hemosafe_v4.html', 'utf8');

// Check for basic HTML structure
const hasHtmlTag = /<html[\s>]/i.test(content);
const hasHeadTag = /<head[\s>]/i.test(content);
const hasBodyTag = /<body[\s>]/i.test(content);

console.log('=== Basic HTML Structure ===');
console.log('Has <html> tag:', hasHtmlTag);
console.log('Has <head> tag:', hasHeadTag);
console.log('Has <body> tag:', hasBodyTag);

// Check for closing tags
const hasClosingHtml = /<\/html>/i.test(content);
const hasClosingHead = /<\/head>/i.test(content);
const hasClosingBody = /<\/body>/i.test(content);

console.log('');
console.log('=== Closing Tags ===');
console.log('Has </html> tag:', hasClosingHtml);
console.log('Has </head> tag:', hasClosingHead);
console.log('Has </body> tag:', hasClosingBody);

// Count opening vs closing tags
const tagPattern = /<\/?(\w+)[^>]*>/g;
const tags = {};
let match;

while ((match = tagPattern.exec(content)) !== null) {
  const tagName = match[1].toLowerCase();
  if (!tags[tagName]) tags[tagName] = { open: 0, close: 0 };
  if (match[0].startsWith('</')) {
    tags[tagName].close++;
  } else {
    tags[tagName].open++;
  }
}

console.log('');
console.log('=== Tag Counts (Open vs Close) ===');
const sortedTags = Object.entries(tags).sort((a, b) => b[1].open - a[1].open).slice(0, 20);
for (const [tag, counts] of sortedTags) {
  const mismatch = counts.open !== counts.close ? ' MISMATCH' : '';
  console.log(tag + ': open=' + counts.open + ', close=' + counts.close + mismatch);
}

console.log('');
console.log('=== Self-Closing Tags ===');
const selfClosing = ['img', 'br', 'hr', 'input', 'meta', 'link', 'area', 'base', 'col', 'embed', 'source', 'track', 'wbr'];
for (const tag of selfClosing) {
  if (tags[tag]) {
    console.log(tag + ': ' + tags[tag].open);
  }
}
