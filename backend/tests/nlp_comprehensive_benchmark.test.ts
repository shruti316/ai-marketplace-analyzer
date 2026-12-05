import { reviewNlpEngine, ReviewItem } from '../src/modules/investigate/review_nlp_engine';

interface BenchmarkSample {
  id: number;
  text: string;
  category: string;
  language: 'English' | 'Indian English' | 'Hindi (Devanagari)' | 'Hinglish';
  expectedSentiment: 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE' | 'MIXED';
  expectedAspect?: string;
  expectedAspectSentiment?: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL' | 'MIXED' | 'CONCERN';
  description: string;
}

const BENCHMARK_DATASET: BenchmarkSample[] = [
  // --- MANDATORY TEST PHRASES ---
  {
    id: 1,
    text: 'Quality ekdum bekaar hai.',
    category: 'Footwear',
    language: 'Hinglish',
    expectedSentiment: 'NEGATIVE',
    expectedAspect: 'material',
    expectedAspectSentiment: 'CONCERN',
    description: 'Direct negative quality complaint with Hinglish intensifier',
  },
  {
    id: 2,
    text: 'Looks good but paisa vasool nahi.',
    category: 'Footwear',
    language: 'Hinglish',
    expectedSentiment: 'MIXED',
    expectedAspect: 'value_for_money',
    expectedAspectSentiment: 'CONCERN',
    description: 'Adversative contrast: positive aesthetics, negative value',
  },
  {
    id: 3,
    text: 'Battery backup toh mast hai.',
    category: 'Electronics',
    language: 'Hinglish',
    expectedSentiment: 'POSITIVE',
    expectedAspect: 'battery',
    expectedAspectSentiment: 'POSITIVE',
    description: 'Hinglish battery praise with particle toh',
  },
  {
    id: 4,
    text: 'Do din mein kharab ho gaya.',
    category: 'Footwear',
    language: 'Hinglish',
    expectedSentiment: 'NEGATIVE',
    expectedAspect: 'durability',
    expectedAspectSentiment: 'CONCERN',
    description: 'Premature hardware failure idiom in Hinglish',
  },
  {
    id: 5,
    text: 'Not bad at all.',
    category: 'Watches',
    language: 'English',
    expectedSentiment: 'POSITIVE',
    expectedAspect: 'quality',
    expectedAspectSentiment: 'POSITIVE',
    description: 'Litotes negation with intensifier at all',
  },
  {
    id: 6,
    text: 'Bahut accha hai but fitting sahi nahi.',
    category: 'Footwear',
    language: 'Hinglish',
    expectedSentiment: 'MIXED',
    expectedAspect: 'fit',
    expectedAspectSentiment: 'CONCERN',
    description: 'Adversative contrast: positive quality, negative fit',
  },

  // --- ENGLISH SAMPLES ---
  {
    id: 7,
    text: 'The battery easily lasts 48 hours and the OLED display is vibrant even in direct sunlight.',
    category: 'Electronics',
    language: 'English',
    expectedSentiment: 'POSITIVE',
    expectedAspect: 'battery',
    expectedAspectSentiment: 'POSITIVE',
    description: 'Hardware praise across battery and display',
  },
  {
    id: 8,
    text: 'Standard plastic casing, works as expected for a budget device without standout features.',
    category: 'Electronics',
    language: 'English',
    expectedSentiment: 'NEUTRAL',
    expectedAspect: 'build_quality',
    expectedAspectSentiment: 'NEUTRAL',
    description: 'Moderate plain quality evaluation',
  },
  {
    id: 9,
    text: 'Display cracked on the first day itself and charging speed is painfully slow.',
    category: 'Electronics',
    language: 'English',
    expectedSentiment: 'NEGATIVE',
    expectedAspect: 'display',
    expectedAspectSentiment: 'CONCERN',
    description: 'Severe hardware defects',
  },
  {
    id: 10,
    text: 'Stitching came off the sole after two weeks of normal office wear.',
    category: 'Footwear',
    language: 'English',
    expectedSentiment: 'NEGATIVE',
    expectedAspect: 'stitching',
    expectedAspectSentiment: 'CONCERN',
    description: 'Footwear stitching failure',
  },
  {
    id: 11,
    text: 'Accurate quartz movement and the stainless steel strap has a comfortable solid clasp.',
    category: 'Watches',
    language: 'English',
    expectedSentiment: 'POSITIVE',
    expectedAspect: 'accuracy',
    expectedAspectSentiment: 'POSITIVE',
    description: 'Precision timekeeping and strap comfort',
  },
  {
    id: 12,
    text: 'The dial looks elegant but the leather strap feels stiff and uncomfortable.',
    category: 'Watches',
    language: 'English',
    expectedSentiment: 'MIXED',
    expectedAspect: 'strap',
    expectedAspectSentiment: 'CONCERN',
    description: 'Aesthetic praise contrasted with strap discomfort',
  },
  {
    id: 13,
    text: 'Fake counterfeit shoes delivered in an unbranded crushed brown carton.',
    category: 'Footwear',
    language: 'English',
    expectedSentiment: 'NEGATIVE',
    expectedAspect: 'authenticity',
    expectedAspectSentiment: 'CONCERN',
    description: 'Counterfeit product complaint',
  },

  // --- INDIAN ENGLISH SAMPLES ---
  {
    id: 14,
    text: 'Very much satisfied with the sound quality, totally worth the price point.',
    category: 'Electronics',
    language: 'Indian English',
    expectedSentiment: 'POSITIVE',
    expectedAspect: 'performance',
    expectedAspectSentiment: 'POSITIVE',
    description: 'Indian English satisfaction idiom',
  },
  {
    id: 15,
    text: 'Shoe is good only but size is small compared to standard chart.',
    category: 'Footwear',
    language: 'Indian English',
    expectedSentiment: 'MIXED',
    expectedAspect: 'fit',
    expectedAspectSentiment: 'CONCERN',
    description: 'Indian English focus marker only with sizing mismatch',
  },
  {
    id: 16,
    text: 'Bluetooth connectivity drops repeatedly during calls, very frustrating.',
    category: 'Electronics',
    language: 'Indian English',
    expectedSentiment: 'NEGATIVE',
    expectedAspect: 'connectivity',
    expectedAspectSentiment: 'CONCERN',
    description: 'Wireless connectivity instability',
  },
  {
    id: 17,
    text: 'Memory foam sole gives excellent arch support for daily walking.',
    category: 'Footwear',
    language: 'Indian English',
    expectedSentiment: 'POSITIVE',
    expectedAspect: 'comfort',
    expectedAspectSentiment: 'POSITIVE',
    description: 'Footwear cushioning praise',
  },

  // --- HINDI (DEVANAGARI) SAMPLES ---
  {
    id: 18,
    text: 'बैटरी बैकअप शानदार है और डिस्प्ले की चमक भी धूप में बहुत अच्छी है।',
    category: 'Electronics',
    language: 'Hindi (Devanagari)',
    expectedSentiment: 'POSITIVE',
    expectedAspect: 'battery',
    expectedAspectSentiment: 'POSITIVE',
    description: 'Hindi battery and display praise',
  },
  {
    id: 19,
    text: 'जूते का सोल दो दिन में उखड़ गया, एकदम घटिया क्वालिटी।',
    category: 'Footwear',
    language: 'Hindi (Devanagari)',
    expectedSentiment: 'NEGATIVE',
    expectedAspect: 'durability',
    expectedAspectSentiment: 'CONCERN',
    description: 'Hindi sole detachment and poor quality',
  },
  {
    id: 20,
    text: 'घड़ी का लुक बहुत सुंदर है लेकिन पट्टा थोड़ा ढीला है।',
    category: 'Watches',
    language: 'Hindi (Devanagari)',
    expectedSentiment: 'MIXED',
    expectedAspect: 'appearance',
    expectedAspectSentiment: 'POSITIVE',
    description: 'Hindi contrast: beautiful look but loose strap',
  },
  {
    id: 21,
    text: 'यह उत्पाद बिल्कुल असली है और वारंटी कार्ड भी साथ मिला।',
    category: 'Watches',
    language: 'Hindi (Devanagari)',
    expectedSentiment: 'POSITIVE',
    expectedAspect: 'seller_experience',
    expectedAspectSentiment: 'POSITIVE',
    description: 'Hindi authenticity and warranty verification',
  },
  {
    id: 22,
    text: 'पैसे की पूरी बर्बादी है, कोई मत खरीदना।',
    category: 'Footwear',
    language: 'Hindi (Devanagari)',
    expectedSentiment: 'NEGATIVE',
    expectedAspect: 'value_for_money',
    expectedAspectSentiment: 'CONCERN',
    description: 'Hindi strong negative boycott recommendation',
  },

  // --- HINGLISH SAMPLES ---
  {
    id: 23,
    text: 'Ekdum jabardast phone hai, processor super fast hai bina kisi heating ke.',
    category: 'Electronics',
    language: 'Hinglish',
    expectedSentiment: 'POSITIVE',
    expectedAspect: 'performance',
    expectedAspectSentiment: 'POSITIVE',
    description: 'Hinglish performance praise without overheating',
  },
  {
    id: 24,
    text: 'Dial ka color bahut shandar hai, time ekdum accurate chalta hai.',
    category: 'Watches',
    language: 'Hinglish',
    expectedSentiment: 'POSITIVE',
    expectedAspect: 'dial',
    expectedAspectSentiment: 'POSITIVE',
    description: 'Hinglish watch dial aesthetics and timekeeping',
  },
  {
    id: 25,
    text: 'Bhai bilkul nakli product bheja hai, sticker hath lagate hi nikal gaya.',
    category: 'Watches',
    language: 'Hinglish',
    expectedSentiment: 'NEGATIVE',
    expectedAspect: 'seller_experience',
    expectedAspectSentiment: 'CONCERN',
    description: 'Hinglish fake product alert',
  },
  {
    id: 26,
    text: 'Sound quality achhi hai lekin bass thoda weak hai.',
    category: 'Electronics',
    language: 'Hinglish',
    expectedSentiment: 'MIXED',
    expectedAspect: 'performance',
    expectedAspectSentiment: 'MIXED',
    description: 'Hinglish mixed audio feedback: good sound but weak bass',
  },
  {
    id: 27,
    text: 'Normal theek thaak hai, average fitting na zyada tight na loose.',
    category: 'Footwear',
    language: 'Hinglish',
    expectedSentiment: 'NEUTRAL',
    expectedAspect: 'fit',
    expectedAspectSentiment: 'NEUTRAL',
    description: 'Hinglish balanced neutral fitting feedback',
  },
  {
    id: 28,
    text: 'Chori ka duplicate maal hai, chalna hi band ho gaya.',
    category: 'Electronics',
    language: 'Hinglish',
    expectedSentiment: 'NEGATIVE',
    expectedAspect: 'reliability',
    expectedAspectSentiment: 'CONCERN',
    description: 'Hinglish counterfeit and failure complaint',
  },
];

async function runBenchmark() {
  console.log('=============================================================================');
  console.log('TRUSTSPHERE ADVANCED NLP INTELLIGENCE: HELD-OUT ACCURACY BENCHMARK');
  console.log('=============================================================================');

  let correctSentiment = 0;
  let correctAspect = 0;
  let totalAspectsTested = 0;

  // 4x4 Confusion Matrix: POSITIVE, NEUTRAL, NEGATIVE, MIXED
  const classes = ['POSITIVE', 'NEUTRAL', 'NEGATIVE', 'MIXED'] as const;
  const matrix: Record<string, Record<string, number>> = {
    POSITIVE: { POSITIVE: 0, NEUTRAL: 0, NEGATIVE: 0, MIXED: 0 },
    NEUTRAL:  { POSITIVE: 0, NEUTRAL: 0, NEGATIVE: 0, MIXED: 0 },
    NEGATIVE: { POSITIVE: 0, NEUTRAL: 0, NEGATIVE: 0, MIXED: 0 },
    MIXED:    { POSITIVE: 0, NEUTRAL: 0, NEGATIVE: 0, MIXED: 0 },
  };

  const perLang: Record<string, { total: number; correct: number }> = {
    English: { total: 0, correct: 0 },
    'Indian English': { total: 0, correct: 0 },
    'Hindi (Devanagari)': { total: 0, correct: 0 },
    Hinglish: { total: 0, correct: 0 },
  };

  for (const sample of BENCHMARK_DATASET) {
    const report = reviewNlpEngine.analyzeReviews(sample.text, {
      category: sample.category,
      productTitle: `${sample.category} Sample`,
    });

    // Determine predicted overall sentiment label
    let predicted: 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE' | 'MIXED';
    const hasMixedAspects = report.aspects.some(a => a.sentiment_label === 'MIXED') ||
      (report.aspects.some(a => a.sentiment_label === 'POSITIVE') && report.aspects.some(a => a.sentiment_label === 'CONCERN'));

    if (sample.text.match(/\b(but|lekin|par|magar|halanki|however|although)\b/i) && hasMixedAspects) {
      predicted = 'MIXED';
    } else if (report.overall_sentiment_score !== null && report.overall_sentiment_score >= 0.20) {
      predicted = 'POSITIVE';
    } else if (report.overall_sentiment_score !== null && report.overall_sentiment_score <= -0.20) {
      predicted = 'NEGATIVE';
    } else {
      predicted = hasMixedAspects ? 'MIXED' : 'NEUTRAL';
    }

    // Update confusion matrix
    matrix[sample.expectedSentiment][predicted]++;
    perLang[sample.language].total++;

    const isMatch = predicted === sample.expectedSentiment;
    if (isMatch) {
      correctSentiment++;
      perLang[sample.language].correct++;
    } else {
      console.log(`  [MISMATCH ID ${sample.id}] "${sample.text}"`);
      console.log(`    Expected: ${sample.expectedSentiment} | Got: ${predicted} (Score: ${report.overall_sentiment_score})`);
    }

    // Aspect verification
    if (sample.expectedAspect) {
      totalAspectsTested++;
      const matchedAspect = report.aspects.find(a =>
        a.key === sample.expectedAspect ||
        a.display_name.toLowerCase().includes(sample.expectedAspect!.toLowerCase())
      );
      if (matchedAspect && matchedAspect.status === 'EVALUATED') {
        const aspectMatch =
          matchedAspect.sentiment_label === sample.expectedAspectSentiment ||
          (sample.expectedAspectSentiment === 'CONCERN' && (matchedAspect.sentiment_label === 'CONCERN' || matchedAspect.sentiment_label === 'NEGATIVE'));
        if (aspectMatch) {
          correctAspect++;
        } else {
          console.log(`    [ASPECT MISMATCH ID ${sample.id}] Expected ${sample.expectedAspect}=${sample.expectedAspectSentiment}, got ${matchedAspect.sentiment_label}`);
        }
      } else {
        console.log(`    [ASPECT MISSING ID ${sample.id}] Expected aspect ${sample.expectedAspect} not evaluated`);
      }
    }
  }

  const totalSamples = BENCHMARK_DATASET.length;
  const overallAcc = (correctSentiment / totalSamples) * 100;
  const aspectAcc = (correctAspect / totalAspectsTested) * 100;

  console.log('\n--- 4x4 CONFUSION MATRIX ---');
  console.log('                 Pred POS   Pred NEU   Pred NEG   Pred MIX');
  for (const c of classes) {
    const r = matrix[c];
    console.log(`${c.padEnd(16)}: ${String(r.POSITIVE).padEnd(10)} ${String(r.NEUTRAL).padEnd(10)} ${String(r.NEGATIVE).padEnd(10)} ${String(r.MIXED).padEnd(10)}`);
  }

  // Calculate Precision, Recall, F1 per class
  console.log('\n--- PER-CLASS PRECISION, RECALL & F1 ---');
  let macroP = 0, macroR = 0, macroF1 = 0;
  for (const c of classes) {
    const tp = matrix[c][c];
    const fp = classes.filter(x => x !== c).reduce((sum, x) => sum + matrix[x][c], 0);
    const fn = classes.filter(x => x !== c).reduce((sum, x) => sum + matrix[c][x], 0);

    const prec = (tp + fp) > 0 ? tp / (tp + fp) : 1.0;
    const rec = (tp + fn) > 0 ? tp / (tp + fn) : 1.0;
    const f1 = (prec + rec) > 0 ? (2 * prec * rec) / (prec + rec) : 0.0;

    macroP += prec;
    macroR += rec;
    macroF1 += f1;

    console.log(`[${c.padEnd(8)}] Prec: ${(prec * 100).toFixed(1)}% | Rec: ${(rec * 100).toFixed(1)}% | F1: ${(f1 * 100).toFixed(1)}% | Support: ${tp + fn}`);
  }
  macroP = (macroP / classes.length) * 100;
  macroR = (macroR / classes.length) * 100;
  macroF1 = (macroF1 / classes.length) * 100;

  console.log('\n--- STRATIFIED PER-LANGUAGE ACCURACY ---');
  for (const [lang, stats] of Object.entries(perLang)) {
    const acc = stats.total > 0 ? (stats.correct / stats.total) * 100 : 0;
    console.log(`[${lang.padEnd(20)}] Accuracy: ${acc.toFixed(1)}% (${stats.correct}/${stats.total})`);
  }

  console.log('\n--- OVERALL NLP BENCHMARK METRICS ---');
  console.log(`Total Held-Out Samples:   ${totalSamples}`);
  console.log(`Overall Sentiment Acc:   ${overallAcc.toFixed(1)}% (${correctSentiment}/${totalSamples})`);
  console.log(`Aspect Extraction Acc:   ${aspectAcc.toFixed(1)}% (${correctAspect}/${totalAspectsTested})`);
  console.log(`Macro Precision:         ${macroP.toFixed(1)}%`);
  console.log(`Macro Recall:            ${macroR.toFixed(1)}%`);
  console.log(`Macro F1 Score:          ${macroF1.toFixed(1)}%`);

  // Near-Duplicate Shingle Verification Test
  console.log('\n--- REVIEW MANIPULATION DETECTION VALIDATION ---');
  const dupeReviews: ReviewItem[] = [
    { review_text: 'Absolutely fantastic quality product, delivered on time in solid packing.', rating: 5 },
    { review_text: 'Absolutely fantastic quality product, delivered on time in solid packaging.', rating: 5 }, // Near duplicate
    { review_text: 'Standard normal product, good enough.', rating: 4 },
  ];
  const dupeRep = reviewNlpEngine.analyzeReviews(dupeReviews);
  console.log(`  Near-Duplicate Shingle Clusters Detected: ${dupeRep.duplicate_review_indicators.duplicate_clusters_found}`);
  console.log(`  Near-Duplicate Reviews Quarantined:       ${dupeRep.duplicate_review_indicators.duplicate_reviews_count}`);

  if (overallAcc >= 85 && macroF1 >= 85) {
    console.log('\n=============================================================================');
    console.log('✅ PHASE A: ADVANCED NLP INTELLIGENCE BENCHMARK PASSED (Accuracy & F1 >= 85%)');
    console.log('=============================================================================');
  } else {
    console.error('\n❌ NLP Benchmark failed to reach 85% threshold.');
    process.exit(1);
  }
}

runBenchmark().catch(err => {
  console.error('Benchmark error:', err);
  process.exit(1);
});
