"use strict";
/* Transactional e-mail text in the three Pitara languages. build(kind, lang, params) -> { subject, text, html }.
   All values are HTML-escaped in the HTML part; only the `link` is turned into a button. */
const LANGS = ["hinglish", "en", "hi"];
const T = {
  en: {
    hello: "Hi {name},", foot: "You are receiving this because of activity on your Pitara account. If this wasn't you, change your password and contact support.", btn: "Open link",
    verify: ["Verify your Pitara email", "Please confirm your email address to finish setting up your account. The link works for 24 hours."],
    reset: ["Reset your Pitara password", "We received a request to reset your password. The link works for 1 hour and only once. If you did not ask for this, ignore this email — your password is unchanged."],
    email_change: ["Confirm your new Pitara email", "Confirm that this address ({email}) should be your new Pitara login email. The link works for 24 hours."],
    password_changed: ["Your Pitara password was changed", "Your password was just changed and other devices were signed out. If this was not you, reset your password immediately."],
    email_changed: ["Your Pitara email was changed", "The email on your account was changed to {email}. If this was not you, contact support right away."],
    role_changed: ["Your Pitara role was changed", "An administrator changed your account role to “{role}”."],
    "app.approved": ["Release approved: {app}", "Version {version} of {app} passed review."],
    "app.published": ["Release published: {app}", "Version {version} of {app} is now live on Pitara."],
    "app.rejected": ["Release rejected: {app}", "Version {version} of {app} was rejected. Reason: {reason}"],
    "app.changes_requested": ["Changes requested: {app}", "The reviewer asked for changes to version {version} of {app}: {reason}"],
    "dev.verification_approved": ["Developer verification approved", "Your developer verification was approved. The verified badge is now on your profile."],
    "dev.verification_rejected": ["Developer verification not approved", "Your verification request was not approved. Reason: {reason}"],
    "review.removed": ["Your review was removed", "A moderator removed your review of {app}. Reason: {reason}"]
  },
  hinglish: {
    hello: "Namaste {name},", foot: "Ye email aapke Pitara account ki activity ki wajah se aaya hai. Agar ye aap nahi the, turant password badlo aur support se baat karo.", btn: "Link kholo",
    verify: ["Apna Pitara email verify karo", "Account setup poora karne ke liye apna email confirm karo. Link 24 ghante tak chalega."],
    reset: ["Pitara password reset karo", "Humein aapka password reset karne ki request mili. Link 1 ghante tak aur sirf ek baar chalega. Agar aapne request nahi ki, is email ko ignore karo — password waisa hi rahega."],
    email_change: ["Naya Pitara email confirm karo", "Confirm karo ki ye address ({email}) aapka naya Pitara login email hoga. Link 24 ghante tak chalega."],
    password_changed: ["Aapka Pitara password badal gaya", "Aapka password abhi badla gaya hai aur doosre devices se sign out kar diya gaya hai. Agar ye aap nahi the, turant password reset karo."],
    email_changed: ["Aapka Pitara email badal gaya", "Aapke account ka email {email} kar diya gaya hai. Agar ye aap nahi the, turant support se baat karo."],
    role_changed: ["Aapka Pitara role badal gaya", "Admin ne aapke account ka role “{role}” kar diya hai."],
    "app.approved": ["Release approve hua: {app}", "{app} ka version {version} review pass kar gaya."],
    "app.published": ["Release publish hua: {app}", "{app} ka version {version} ab Pitara par live hai."],
    "app.rejected": ["Release reject hua: {app}", "{app} ka version {version} reject hua. Wajah: {reason}"],
    "app.changes_requested": ["Badlav chahiye: {app}", "Reviewer ne {app} ke version {version} mein badlav maange hain: {reason}"],
    "dev.verification_approved": ["Developer verification approve hua", "Aapka developer verification approve ho gaya. Verified badge ab aapki profile par hai."],
    "dev.verification_rejected": ["Developer verification approve nahi hua", "Aapki verification request approve nahi hui. Wajah: {reason}"],
    "review.removed": ["Aapka review hata diya gaya", "Moderator ne {app} par aapka review hata diya. Wajah: {reason}"]
  },
  hi: {
    hello: "नमस्ते {name},", foot: "यह ईमेल आपके Pitara खाते की गतिविधि के कारण भेजा गया है। अगर यह आप नहीं थे, तो तुरंत पासवर्ड बदलें और सपोर्ट से संपर्क करें।", btn: "लिंक खोलें",
    verify: ["अपना Pitara ईमेल सत्यापित करें", "खाता सेटअप पूरा करने के लिए अपना ईमेल पता कन्फ़र्म करें। लिंक 24 घंटे तक चलेगा।"],
    reset: ["Pitara पासवर्ड रीसेट करें", "हमें आपका पासवर्ड रीसेट करने का अनुरोध मिला। लिंक 1 घंटे तक और सिर्फ़ एक बार चलेगा। अगर आपने अनुरोध नहीं किया, तो इस ईमेल को अनदेखा करें — पासवर्ड वैसा ही रहेगा।"],
    email_change: ["नया Pitara ईमेल कन्फ़र्म करें", "कन्फ़र्म करें कि यह पता ({email}) आपका नया Pitara लॉगिन ईमेल होगा। लिंक 24 घंटे तक चलेगा।"],
    password_changed: ["आपका Pitara पासवर्ड बदल गया", "आपका पासवर्ड अभी बदला गया है और दूसरे डिवाइस से साइन-आउट कर दिया गया है। अगर यह आप नहीं थे, तो तुरंत पासवर्ड रीसेट करें।"],
    email_changed: ["आपका Pitara ईमेल बदल गया", "आपके खाते का ईमेल {email} कर दिया गया है। अगर यह आप नहीं थे, तो तुरंत सपोर्ट से संपर्क करें।"],
    role_changed: ["आपकी Pitara भूमिका बदल गई", "एडमिन ने आपके खाते की भूमिका “{role}” कर दी है।"],
    "app.approved": ["रिलीज़ मंज़ूर: {app}", "{app} का वर्शन {version} रिव्यू में पास हो गया।"],
    "app.published": ["रिलीज़ प्रकाशित: {app}", "{app} का वर्शन {version} अब Pitara पर लाइव है।"],
    "app.rejected": ["रिलीज़ अस्वीकृत: {app}", "{app} का वर्शन {version} अस्वीकार हुआ। कारण: {reason}"],
    "app.changes_requested": ["बदलाव ज़रूरी: {app}", "रिव्यूअर ने {app} के वर्शन {version} में बदलाव माँगे हैं: {reason}"],
    "dev.verification_approved": ["डेवलपर वेरिफ़िकेशन मंज़ूर", "आपका डेवलपर वेरिफ़िकेशन मंज़ूर हो गया। वेरिफ़ाइड बैज अब आपकी प्रोफ़ाइल पर है।"],
    "dev.verification_rejected": ["डेवलपर वेरिफ़िकेशन मंज़ूर नहीं हुआ", "आपका वेरिफ़िकेशन अनुरोध मंज़ूर नहीं हुआ। कारण: {reason}"],
    "review.removed": ["आपका रिव्यू हटा दिया गया", "मॉडरेटर ने {app} पर आपका रिव्यू हटा दिया। कारण: {reason}"]
  }
};
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fill = (s, p) => s.replace(/\{(\w+)\}/g, (m, k) => (p[k] != null ? String(p[k]).replace(/[\r\n]+/g, " ") : ""));
const kinds = () => Object.keys(T.en).filter((k) => !["hello", "foot", "btn"].includes(k));

function build(kind, lang, p) {
  const L = T[LANGS.includes(lang) ? lang : "hinglish"], src = L[kind];
  if (!src) throw new Error("unknown mail template: " + kind);
  p = p || {};
  const subject = fill(src[0], p), lines = [fill(L.hello, { name: p.name || "" }).replace(/\s+,/, ","), "", fill(src[1], p)];
  if (p.link) lines.push("", p.link);
  lines.push("", "— Pitara", "", L.foot);
  const text = lines.join("\n");
  const html = '<!doctype html><html><body style="margin:0;background:#f5f5f7;font-family:Arial,Helvetica,sans-serif"><div style="max-width:520px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:24px;color:#1a1a22">' +
    '<h1 style="font-size:18px;margin:0 0 16px">' + esc(subject) + "</h1><p>" + esc(fill(L.hello, { name: p.name || "" })) + "</p><p>" + esc(fill(src[1], p)) + "</p>" +
    (p.link ? '<p><a href="' + esc(p.link) + '" style="display:inline-block;background:#5b4bff;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px">' + esc(L.btn) + '</a></p><p style="font-size:12px;color:#555;word-break:break-all">' + esc(p.link) + "</p>" : "") +
    '<p style="font-size:12px;color:#666;margin-top:24px">' + esc(L.foot) + "</p></div></div></body></html>";
  return { subject, text, html };
}
module.exports = { build, kinds, LANGS };
