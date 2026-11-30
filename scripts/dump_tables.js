const cheerio = require('cheerio');

async function main() {
  const url = 'https://www.investorgain.com/ipo/fusion-cx-ipo/1792/';
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
  });
  const html = await res.text();
  const $ = cheerio.load(html);

  console.log('Title:', $('h1').text().trim());
  $('table').each((i, tbl) => {
    console.log(`\n=== Table ${i} ===`);
    $(tbl).find('tr').slice(0, 8).each((j, tr) => {
      const row = $(tr).find('th, td').map((_, cell) => $(cell).text().trim().replace(/\s+/g, ' ')).get().join(' | ');
      if (row) console.log('  ' + row);
    });
  });
}

main().catch(console.error);
