const fs = require('fs');
const path = require('path');

const filePath = 'hemosafe_v4.html';

try {
  const content = fs.readFileSync(filePath, 'utf8');
  
  console.log('=== HTML File Analysis ===');
  console.log('File size:', content.length, 'characters');
  console.log('');
  
  // Check for common syntax errors
  const errors = [];
  
  // Check for unmatched quotes in tags
  const tagRegex = /<[^>]*>/g;
  let tagMatch;
  let tagCount = 0;
  
  while ((tagMatch = tagRegex.exec(content)) !== null) {
    tagCount++;
    const tag = tagMatch[0];
    
    // Count quotes
    const singleQuotes = (tag.match(/'/g) || []).length;
    const doubleQuotes = (tag.match(/"/g) || []).length;
    
    if (singleQuotes % 2 !== 0) {
      errors.push('Unmatched single quotes in tag at position ' + tagMatch.index + ': ' + tag.substring(0, 50));
    }
    if (doubleQuotes % 2 !== 0) {
      errors.push('Unmatched double quotes in tag at position ' + tagMatch.index + ': ' + tag.substring(0, 50));
    }
  }
  
  console.log('Total tags found:', tagCount);
  console.log('');
  
  // Check for unclosed tags (simple check)
  const openTags = {};
  const tagPattern = /<\/?(\w+)[^>]*>/g;
  let match;
  
  while ((match = tagPattern.exec(content)) !== null) {
    const tagName = match[1].toLowerCase();
    const isClosing = match[0].startsWith('</');
    
    if (!isClosing) {
      openTags[tagName] = (openTags[tagName] || 0) + 1;
    } else {
      openTags[tagName] = (openTags[tagName] || 0) - 1;
    }
  }
  
  console.log('=== Potentially Unclosed Tags ===');
  let hasUnclosed = false;
  for (const [tag, count] of Object.entries(openTags)) {
    if (count > 0) {
      console.log(tag + ': ' + count + ' more opening than closing');
      hasUnclosed = true;
    }
  }
  if (!hasUnclosed) {
    console.log('No unclosed tags detected (all opening tags have closing tags)');
  }
  
  console.log('');
  console.log('=== Syntax Issues ===');
  if (errors.length > 0) {
    console.log('Found ' + errors.length + ' potential issues:');
    errors.slice(0, 10).forEach(err => console.log('  - ' + err));
    if (errors.length > 10) {
      console.log('  ... and ' + (errors.length - 10) + ' more');
    }
  } else {
    console.log('No obvious syntax errors found');
  }
  
  // Check file structure
  console.log('');
  console.log('=== File Structure ===');
  console.log('Starts with:', content.substring(0, 100).replace(/\n/g, ' '));
  console.log('Ends with:', content.substring(Math.max(0, content.length - 100)).replace(/\n/g, ' '));
  
} catch (err) {
  console.error('Error reading file:', err.message);
}
