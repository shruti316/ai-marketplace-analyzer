import { reviewNlpEngine } from '../src/modules/investigate/review_nlp_engine';

const text = 'Bahut accha hai but fitting sahi nahi.';
const clauses = text
  .split(/(?<=[.!?|।])\s+|\s+(?:but|however|although|though|yet|while|whereas|par|lekin|magar|kintu|parantu|per|halanki)\s+|,\s*(?:but|however|lekin|par|magar)\s+/i)
  .map(c => c.trim())
  .filter(Boolean);

console.log('CLAUSES:', clauses);
for (const c of clauses) {
  console.log(`  Clause "${c}":`, reviewNlpEngine.analyzeSentenceSentiment(c));
}
const rep = reviewNlpEngine.analyzeReviews(text, { category: 'Footwear', productTitle: 'Red Tape Sneaker' });
console.log('REPORT ASPECTS:');
for (const a of rep.aspects.filter(a => a.status === 'EVALUATED')) {
  console.log(`  ${a.display_name}: ${a.sentiment_label} (${a.sentiment_score}), positive=${a.positive_mentions}, negative=${a.negative_mentions}`);
}
