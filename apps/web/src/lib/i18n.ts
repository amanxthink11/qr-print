import { useCallback, useState } from 'react'
import { brand, stable } from '@brand'

const en = {
  appName: brand.name as string,
  tagline: brand.tagline as string,
  homeScan: 'Scan the QR code at a print shop to send your document.',
  recent: 'Your recent prints',
  loadingShop: 'Finding the shop…',
  shopNotFound: 'Shop not found. Please scan the QR code at the counter again.',
  online: 'Counter online',
  offline: 'Counter offline: your job will wait until the shop opens the app.',
  notAccepting: 'This shop is not accepting uploads right now.',
  yourName: 'Your name',
  namePlaceholder: 'So the shop can call you',
  chooseFiles: 'Choose PDF or photos',
  chooseHint: 'PDF, JPG or PNG, up to 25 MB. Several photos become one PDF.',
  addMore: 'Add more',
  clear: 'Clear',
  preparing: 'Preparing your document…',
  pages: 'pages',
  page: 'page',
  copies: 'Copies',
  color: 'Colour',
  bw: 'Black & white',
  sides: 'Sides',
  single: 'One-sided',
  double: 'Two-sided',
  paper: 'Paper',
  orientation: 'Orientation',
  portrait: 'Portrait',
  landscape: 'Landscape',
  estimate: 'Estimated price',
  send: 'Send to counter',
  stepCreate: 'Checking with the shop…',
  stepUpload: 'Uploading…',
  stepVerify: 'Checking the file…',
  privacy: 'Your file is private, only this shop can open it, and it is deleted automatically after printing or within 24 hours.',
  statusTitle: 'Print status',
  status_uploading: 'Uploading',
  status_pending: 'Waiting at the counter',
  status_printing: 'Printing now',
  status_printed: 'Sent to the printer: please collect it at the counter',
  status_rejected: 'Not printed',
  status_expired: 'Expired',
  sendAnother: 'Send another document',
  jobNotFound: 'This print job could not be found. The link may be incomplete or the job has expired.',
  language: 'हिंदी',
  amount: 'Amount',
  payUpi: 'Pay with UPI',
  payDirect: 'Payment goes directly to',
  payShow: 'PrintMonk does not see or confirm UPI payments. Show the confirmation in your UPI app at the counter.',
  pagesToPrint: 'Pages to print',
  allPages: 'All',
  someP: 'Choose',
  rangeHint: 'Example: 1-3, 5',
  printingPages: 'Printing',
  ofPages: 'of',
  estimateNote: 'Estimate from the shop’s price list. The shop decides the final amount.',
  payAtCounter: 'Pay at the counter when you collect your print.',
  iPaid: 'I have paid',
  payment_unpaid: 'Not paid yet',
  payment_unverified: 'Payment reported: waiting for the shop to confirm',
  payment_paid: 'Payment confirmed by the shop',
  paymentTitle: 'Payment',
}

type Dict = typeof en

const hi: Dict = {
  appName: brand.name,
  tagline: brand.taglineHi,
  homeScan: 'डॉक्यूमेंट भेजने के लिए प्रिंट शॉप पर लगा QR कोड स्कैन करें।',
  recent: 'आपके हाल के प्रिंट',
  loadingShop: 'दुकान ढूँढ रहे हैं…',
  shopNotFound: 'दुकान नहीं मिली। कृपया काउंटर पर QR कोड फिर से स्कैन करें।',
  online: 'काउंटर ऑनलाइन है',
  offline: 'काउंटर ऑफ़लाइन है: दुकान के ऐप खोलने तक आपका जॉब इंतज़ार करेगा।',
  notAccepting: 'यह दुकान अभी अपलोड नहीं ले रही है।',
  yourName: 'आपका नाम',
  namePlaceholder: 'ताकि दुकानदार आपको बुला सके',
  chooseFiles: 'PDF या फ़ोटो चुनें',
  chooseHint: 'PDF, JPG या PNG, 25 MB तक। कई फ़ोटो एक PDF बन जाती हैं।',
  addMore: 'और जोड़ें',
  clear: 'हटाएँ',
  preparing: 'डॉक्यूमेंट तैयार हो रहा है…',
  pages: 'पेज',
  page: 'पेज',
  copies: 'कॉपी',
  color: 'रंगीन',
  bw: 'ब्लैक एंड व्हाइट',
  sides: 'साइड',
  single: 'एक तरफ़',
  double: 'दोनों तरफ़',
  paper: 'कागज़',
  orientation: 'दिशा',
  portrait: 'खड़ा',
  landscape: 'आड़ा',
  estimate: 'अनुमानित कीमत',
  send: 'काउंटर पर भेजें',
  stepCreate: 'दुकान से जाँच रहे हैं…',
  stepUpload: 'अपलोड हो रहा है…',
  stepVerify: 'फ़ाइल जाँच रहे हैं…',
  privacy: 'आपकी फ़ाइल निजी है, सिर्फ़ यही दुकान उसे खोल सकती है, और प्रिंट के बाद या 24 घंटे में अपने आप मिट जाती है।',
  statusTitle: 'प्रिंट स्थिति',
  status_uploading: 'अपलोड हो रहा है',
  status_pending: 'काउंटर पर इंतज़ार में',
  status_printing: 'अभी प्रिंट हो रहा है',
  status_printed: 'प्रिंटर को भेज दिया गया: कृपया काउंटर से ले लें',
  status_rejected: 'प्रिंट नहीं हुआ',
  status_expired: 'समय समाप्त',
  sendAnother: 'दूसरा डॉक्यूमेंट भेजें',
  jobNotFound: 'यह प्रिंट जॉब नहीं मिला। लिंक अधूरा हो सकता है या जॉब की समय-सीमा खत्म हो गई है।',
  language: 'English',
  amount: 'राशि',
  payUpi: 'UPI से भुगतान करें',
  payDirect: 'भुगतान सीधे इन्हें जाता है:',
  payShow: 'PrintMonk UPI भुगतान न देखता है, न उसकी पुष्टि करता है। काउंटर पर अपने UPI ऐप में भुगतान की पुष्टि दिखाएँ।',
  pagesToPrint: 'कौन से पेज छापें',
  allPages: 'सभी',
  someP: 'चुनें',
  rangeHint: 'उदाहरण: 1-3, 5',
  printingPages: 'छपेंगे',
  ofPages: 'में से',
  estimateNote: 'दुकान की रेट-सूची से अनुमान। अंतिम राशि दुकान तय करेगी।',
  payAtCounter: 'प्रिंट लेते समय काउंटर पर भुगतान करें।',
  iPaid: 'मैंने भुगतान कर दिया',
  payment_unpaid: 'अभी भुगतान नहीं हुआ',
  payment_unverified: 'भुगतान की सूचना भेजी गई: दुकान की पुष्टि का इंतज़ार',
  payment_paid: 'दुकान ने भुगतान की पुष्टि कर दी',
  paymentTitle: 'भुगतान',
}

export const dicts = { en, hi }
export type Lang = keyof typeof dicts
export type TKey = keyof Dict

const LANG_KEY = stable.storageKeys.language

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY)
    if (saved === 'en' || saved === 'hi') return saved
  } catch {
    /* ignore */
  }
  return navigator.language?.toLowerCase().startsWith('hi') ? 'hi' : 'en'
}

export function useI18n() {
  const [lang, setLang] = useState<Lang>(initialLang)
  const t = useCallback((key: TKey) => dicts[lang][key], [lang])
  const toggle = useCallback(() => {
    setLang(prev => {
      const next: Lang = prev === 'en' ? 'hi' : 'en'
      try {
        localStorage.setItem(LANG_KEY, next)
      } catch {
        /* ignore */
      }
      document.documentElement.lang = next
      return next
    })
  }, [])
  return { lang, t, toggle }
}

export type T = (key: TKey) => string
