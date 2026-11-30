import { NextResponse } from 'next/server';
import crypto from 'crypto';
import * as cheerio from 'cheerio';

export const dynamic = 'force-dynamic';

function encryptMufgToken(token: string): string {
  const key = Buffer.from('8080808080808080', 'utf8');
  const iv = Buffer.from('8080808080808080', 'utf8');
  const cipher = crypto.createCipheriv('aes-128-cbc', key, iv);
  let encrypted = cipher.update(token, 'utf8', 'base64');
  encrypted += cipher.final('base64');
  return encrypted;
}

// 1. GET: Fetch active IPOs across all 3 registrars
export async function GET() {
  const registrarsData: {
    linkIntime: Array<{ id: string; name: string }>;
    bigshare: Array<{ id: string; name: string }>;
    kfintech: Array<{ id: string; name: string }>;
  } = {
    linkIntime: [],
    bigshare: [],
    kfintech: [],
  };

  // 1. Link Intime / MUFG
  try {
    const res = await fetch('https://in.mpms.mufg.com/Initial_Offer/IPO.aspx/GetDetails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Referer': 'https://in.mpms.mufg.com/Initial_Offer/public-issues.html',
      },
      body: '{}',
      cache: 'no-store',
    });
    if (res.ok) {
      const data = await res.json();
      const xml = data.d || '';
      const matches = [...xml.matchAll(/<company_id>(\d+)<\/company_id>\s*<companyname>([^<]+)<\/companyname>/g)];
      registrarsData.linkIntime = matches.map((m) => ({
        id: m[1],
        name: m[2].trim().replace(/&nbsp;/g, ' '),
      }));
    }
  } catch (err) {
    console.error('Error fetching Link Intime IPO list:', err);
  }

  // 2. Bigshare
  try {
    const res = await fetch('https://ipo.bigshareonline.com/IPO_Status.html', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      cache: 'no-store',
    });
    if (res.ok) {
      const html = await res.text();
      const $ = cheerio.load(html);
      $('#ddlCompany option').each((_, el) => {
        const val = $(el).attr('value');
        const text = $(el).text().trim();
        if (val && val !== '0' && !text.includes('--Select')) {
          registrarsData.bigshare.push({ id: val, name: text });
        }
      });
    }
  } catch (err) {
    console.error('Error fetching Bigshare IPO list:', err);
  }

  // 3. KFintech
  try {
    const res = await fetch('https://ipostatus.kfintech.com/static/js/main.9f7d02b5.js', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        'Referer': 'https://ipostatus.kfintech.com/',
      },
      cache: 'no-store',
    });
    if (res.ok) {
      const js = await res.text();
      const match = js.match(/(\[\{"clientId":"\d+","name":"[^"]+"\}[\s\S]*?\])/);
      if (match) {
        try {
          const list = JSON.parse(match[1]);
          registrarsData.kfintech = list.map((item: any) => ({
            id: item.clientId,
            name: item.name,
          }));
        } catch {}
      }
    }
  } catch (err) {
    console.error('Error fetching KFintech IPO list:', err);
  }

  return NextResponse.json({
    success: true,
    data: registrarsData,
  });
}

// 2. POST: Check allotment for one or multiple PANs
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { registrar, companyId, pans } = body as {
      registrar: 'LINK_INTIME' | 'KFINTECH' | 'BIGSHARE';
      companyId: string;
      pans: Array<{ id?: string; name?: string; pan: string }>;
    };

    if (!registrar || !companyId || !Array.isArray(pans) || pans.length === 0) {
      return NextResponse.json(
        { error: 'Missing required parameters: registrar, companyId, and pans array' },
        { status: 400 }
      );
    }

    // Clean PAN numbers
    const cleanPans = pans.map((p) => ({
      ...p,
      pan: (p.pan || '').trim().toUpperCase(),
    }));

    // === REGISTRAR 1: LINK INTIME (MUFG) ===
    if (registrar === 'LINK_INTIME') {
      // 1. Get generator token
      let encryptedToken = '';
      try {
        const tokenRes = await fetch('https://in.mpms.mufg.com/Initial_Offer/IPO.aspx/generateToken', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
            'Referer': 'https://in.mpms.mufg.com/Initial_Offer/public-issues.html',
          },
          body: '{}',
        });
        if (tokenRes.ok) {
          const tokenJson = await tokenRes.json();
          encryptedToken = encryptMufgToken(tokenJson.d);
        }
      } catch (err) {
        console.error('Failed to get Link Intime token:', err);
      }

      const results = await Promise.all(
        cleanPans.map(async (item) => {
          if (!item.pan || item.pan.length < 10) {
            return {
              name: item.name || 'Unknown',
              pan: item.pan,
              status: 'INVALID_PAN',
              message: 'Invalid PAN format',
            };
          }

          try {
            const searchRes = await fetch('https://in.mpms.mufg.com/Initial_Offer/IPO.aspx/SearchOnPan', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Referer': 'https://in.mpms.mufg.com/Initial_Offer/public-issues.html',
              },
              body: JSON.stringify({
                clientid: companyId,
                PAN: item.pan,
                IFSC: '',
                CHKVAL: '1',
                token: encryptedToken,
              }),
            });

            if (!searchRes.ok) {
              return {
                name: item.name,
                pan: item.pan,
                status: 'ERROR',
                message: `Registrar server returned status ${searchRes.status}`,
              };
            }

            const searchJson = await searchRes.json();
            const xml = searchJson.d || '';

            // Check if record exists
            if (!xml.includes('<Table>') || xml.includes('<Table />') || xml.includes('<Table/>')) {
              return {
                name: item.name,
                pan: item.pan,
                status: 'NOT_APPLIED',
                message: 'Not applied - No bid record found in registrar book for this PAN',
                sharesApplied: 0,
                sharesAllotted: 0,
              };
            }

            // Extract fields from XML
            const nameMatch = xml.match(/<NAME1>([^<]*)<\/NAME1>/i);
            const sharesMatch = xml.match(/<SHARES>([^<]*)<\/SHARES>/i);
            const allotMatch = xml.match(/<ALLOT>([^<]*)<\/ALLOT>/i);
            const priceMatch = xml.match(/<offer_price>([^<]*)<\/offer_price>/i);
            const refundMatch = xml.match(/<RFNDAMT>([^<]*)<\/RFNDAMT>/i);
            const dpMatch = xml.match(/<DPCLITID>([^<]*)<\/DPCLITID>/i);
            const catMatch = xml.match(/<PEMNDG>([^<]*)<\/PEMNDG>/i);
            const reasonMatch = xml.match(/<REASON>([^<]*)<\/REASON>/i) || xml.match(/<REMARKS>([^<]*)<\/REMARKS>/i);

            const sharesApplied = parseInt(sharesMatch?.[1] || '0', 10);
            const sharesAllotted = parseInt(allotMatch?.[1] || '0', 10);
            const refundAmt = parseFloat(refundMatch?.[1] || '0');
            const offerPrice = parseFloat(priceMatch?.[1] || '0');
            const holderName = nameMatch?.[1]?.trim() || '';
            const dpClientId = dpMatch?.[1]?.trim() || '';
            const category = catMatch?.[1]?.trim() || 'Retail';
            const rawReason = reasonMatch?.[1]?.trim() || '';

            let status: 'ALLOTTED' | 'NOT_ALLOTTED' | 'NOT_APPLIED' | 'REJECTED' = 'NOT_APPLIED';
            let message = '';
            let rejectionReason = '';

            if (sharesApplied === 0 && sharesAllotted === 0) {
              status = 'NOT_APPLIED';
              message = 'Not applied - No bid record found in registrar book for this PAN';
            } else if (sharesAllotted > 0) {
              status = 'ALLOTTED';
              message = `Allotted ${sharesAllotted} shares @ ₹${offerPrice || ''}`;
            } else if (sharesApplied > 0 && sharesAllotted === 0) {
              const isRejected = rawReason && /(reject|fail|invalid|cancel|bounce|duplicate|tech)/i.test(rawReason);
              if (isRejected) {
                status = 'REJECTED';
                rejectionReason = rawReason;
                message = `Application Rejected: ${rawReason}`;
              } else {
                status = 'NOT_ALLOTTED';
                message = rawReason || `Applied for ${sharesApplied} shares. Not allotted (Refund issued).`;
              }
            }

            return {
              name: item.name,
              pan: item.pan,
              holderName,
              status,
              sharesApplied,
              sharesAllotted,
              refundAmount: refundAmt || (sharesApplied > 0 && offerPrice > 0 ? sharesApplied * offerPrice : 0),
              offerPrice,
              dpClientId,
              category,
              message,
              rejectionReason,
            };
          } catch (err: any) {
            return {
              name: item.name,
              pan: item.pan,
              status: 'ERROR',
              message: err.message || 'Error querying registrar',
            };
          }
        })
      );

      return NextResponse.json({ success: true, registrar: 'LINK_INTIME', results });
    }

    // === REGISTRAR 2: KFINTECH ===
    if (registrar === 'KFINTECH') {
      const results = await Promise.all(
        cleanPans.map(async (item) => {
          if (!item.pan || item.pan.length < 10) {
            return {
              name: item.name || 'Unknown',
              pan: item.pan,
              status: 'INVALID_PAN',
              message: 'Invalid PAN format',
            };
          }

          try {
            const res = await fetch(
              `https://0uz601ms56.execute-api.ap-south-1.amazonaws.com/prod/api/query?type=pan`,
              {
                headers: {
                  reqparam: item.pan,
                  client_id: companyId,
                  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                  Referer: 'https://ipostatus.kfintech.com/',
                  Origin: 'https://ipostatus.kfintech.com',
                },
              }
            );

            if (res.status === 404) {
              return {
                name: item.name,
                pan: item.pan,
                status: 'NOT_APPLIED',
                message: 'Not applied - No record found in registrar book for this PAN',
                sharesApplied: 0,
                sharesAllotted: 0,
              };
            }

            if (!res.ok) {
              return {
                name: item.name,
                pan: item.pan,
                status: 'ERROR',
                message: `Registrar server returned status ${res.status}`,
              };
            }

            const data = await res.json();
            const records = Array.isArray(data) ? data : data.data || [data];
            const primary = records[0] || {};

            if (!primary || Object.keys(primary).length === 0 || (!primary.App_Shares && !primary.All_Shares && !primary.Name)) {
              return {
                name: item.name,
                pan: item.pan,
                status: 'NOT_APPLIED',
                message: 'Not applied - No record found in registrar book for this PAN',
                sharesApplied: 0,
                sharesAllotted: 0,
              };
            }

            const sharesApplied = parseInt(primary.App_Shares || '0', 10);
            const sharesAllotted = parseInt(primary.All_Shares || '0', 10);
            const holderName = primary.Name || '';
            const appNo = primary.Appln_No || '';
            const dpClientId = primary.DP_CLID || '';
            const category = primary.category || 'Retail';
            const rawRemarks = primary.Remarks || primary.Reason || primary.Status || '';

            let status: 'ALLOTTED' | 'NOT_ALLOTTED' | 'NOT_APPLIED' | 'REJECTED' = 'NOT_APPLIED';
            let message = '';
            let rejectionReason = '';

            if (sharesApplied === 0 && sharesAllotted === 0) {
              status = 'NOT_APPLIED';
              message = 'Not applied - No bid record found in registrar book for this PAN';
            } else if (sharesAllotted > 0) {
              status = 'ALLOTTED';
              message = `Allotted ${sharesAllotted} shares`;
            } else if (sharesApplied > 0 && sharesAllotted === 0) {
              const isRejected = rawRemarks && /(reject|fail|invalid|cancel|bounce|duplicate|tech)/i.test(rawRemarks);
              if (isRejected) {
                status = 'REJECTED';
                rejectionReason = rawRemarks;
                message = `Application Rejected: ${rawRemarks}`;
              } else {
                status = 'NOT_ALLOTTED';
                message = rawRemarks || `Applied for ${sharesApplied} shares. Not allotted (Refund issued).`;
              }
            }

            return {
              name: item.name,
              pan: item.pan,
              holderName,
              status,
              sharesApplied,
              sharesAllotted,
              refundAmount: 0,
              offerPrice: 0,
              applicationNumber: appNo,
              dpClientId,
              category,
              message,
              rejectionReason,
            };
          } catch (err: any) {
            return {
              name: item.name,
              pan: item.pan,
              status: 'ERROR',
              message: err.message || 'Error querying registrar',
            };
          }
        })
      );

      return NextResponse.json({ success: true, registrar: 'KFINTECH', results });
    }

    // === REGISTRAR 3: BIGSHARE ===
    if (registrar === 'BIGSHARE') {
      const results = await Promise.all(
        cleanPans.map(async (item) => {
          if (!item.pan || item.pan.length < 10) {
            return {
              name: item.name || 'Unknown',
              pan: item.pan,
              status: 'INVALID_PAN',
              message: 'Invalid PAN format',
            };
          }

          try {
            const payload = {
              Applicationno: '',
              Company: companyId,
              SelectionType: 'PN',
              PanNo: item.pan,
              txtcsdl: '',
              txtDPID: '',
              txtClId: '',
              ddlType: '0',
              lang: 'en',
            };

            const res = await fetch('https://ipo.bigshareonline.com/Data.aspx/FetchIpodetails', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Referer': 'https://ipo.bigshareonline.com/IPO_Status.html',
              },
              body: JSON.stringify(payload),
            });

            if (!res.ok) {
              return {
                name: item.name,
                pan: item.pan,
                status: 'ERROR',
                message: `Registrar server returned status ${res.status}`,
              };
            }

            const data = await res.json();
            const comp = data.d || {};

            if (comp.Status === 'NOTFOUND' || !comp.Records || comp.Records.length === 0) {
              // Check if top-level fields exist
              if (!comp.Name && !comp.APPLIED) {
                return {
                  name: item.name,
                  pan: item.pan,
                  status: 'NOT_APPLIED',
                  message: 'Not applied - No bid record found in registrar book for this PAN',
                  sharesApplied: 0,
                  sharesAllotted: 0,
                };
              }
            }

            const record = comp.Records?.[0] || comp;
            const sharesApplied = parseInt(record.APPLIED || '0', 10);
            const sharesAllotted = parseInt(record.ALLOTED || '0', 10);
            const holderName = record.Name || '';
            const appNo = record.APPLICATION_NO || '';
            const dpClientId = record.DPID || '';
            const rawRemarks = record.REMARKS || record.STATUS || '';

            let status: 'ALLOTTED' | 'NOT_ALLOTTED' | 'NOT_APPLIED' | 'REJECTED' = 'NOT_APPLIED';
            let message = '';
            let rejectionReason = '';

            if (sharesApplied === 0 && sharesAllotted === 0) {
              status = 'NOT_APPLIED';
              message = 'Not applied - No bid record found in registrar book for this PAN';
            } else if (sharesAllotted > 0) {
              status = 'ALLOTTED';
              message = `Allotted ${sharesAllotted} shares`;
            } else if (sharesApplied > 0 && sharesAllotted === 0) {
              const isRejected = rawRemarks && /(reject|fail|invalid|cancel|bounce|duplicate|tech)/i.test(rawRemarks);
              if (isRejected) {
                status = 'REJECTED';
                rejectionReason = rawRemarks;
                message = `Application Rejected: ${rawRemarks}`;
              } else {
                status = 'NOT_ALLOTTED';
                message = rawRemarks || `Applied for ${sharesApplied} shares. Not allotted (Refund issued).`;
              }
            }

            return {
              name: item.name,
              pan: item.pan,
              holderName,
              status,
              sharesApplied,
              sharesAllotted,
              refundAmount: 0,
              offerPrice: 0,
              applicationNumber: appNo,
              dpClientId,
              category: 'Retail',
              message,
              rejectionReason,
            };
          } catch (err: any) {
            return {
              name: item.name,
              pan: item.pan,
              status: 'ERROR',
              message: err.message || 'Error querying registrar',
            };
          }
        })
      );

      return NextResponse.json({ success: true, registrar: 'BIGSHARE', results });
    }

    return NextResponse.json({ error: 'Unsupported registrar' }, { status: 400 });
  } catch (error: any) {
    console.error('Allotment API Error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
