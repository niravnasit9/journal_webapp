const cheerio = require('cheerio');

async function main() {
  const res = await fetch('https://www.investorgain.com/ipo/jio-platforms-ipo/2306/', {
    headers: { 'User-Agent': 'Mozilla/5.0' }
  });
  const html = await res.text();
  const $ = cheerio.load(html);

  console.log('Title:', $('h1').text().trim());

  $('table').each((i, tbl) => {
    console.log(`\n=== Table ${i} ===`);
    $(tbl).find('tr').slice(0, 10).each((_, r) => {
      const row = $(r).find('th, td').map((_, c) => $(c).text().trim().replace(/\s+/g, ' ')).get().join(' | ');
      if (row) console.log('  ' + row);
    });
  });

  // Search for any mentions of shareholder
  $('p, div, span, li, td').each((_, el) => {
    const t = $(el).text();
    if (t.toLowerCase().includes('shareholder') && t.length < 200) {
      console.log('Shareholder mention:', t.trim().replace(/\s+/g, ' '));
    }
  });
}

main().catch(console.error);
