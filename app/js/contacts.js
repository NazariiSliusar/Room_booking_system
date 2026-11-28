/* Contact card at the bottom of the left sidebar: one place for all questions.
   To change the address or texts, edit only the constants below. */
(function () {
  var EMAIL = "zlatasta@edu.aau.at";
  var SUBJECT = "Smart Campus Room Assistant - question";

  var aside = document.querySelector("aside");
  if (!aside || document.getElementById("contact-card")) return;

  var subject = encodeURIComponent(SUBJECT);
  var mailto = "mailto:" + EMAIL + "?subject=" + subject;
  var outlook = "https://outlook.office.com/mail/deeplink/compose?to=" +
    encodeURIComponent(EMAIL) + "&subject=" + subject;

  var card = document.createElement("div");
  card.id = "contact-card";
  card.className = "m-4 p-4 rounded-lg bg-white/10 border border-white/15";
  card.innerHTML =
    '<div class="flex items-center gap-2 text-sm font-semibold">' +
      '<iconify-icon icon="lucide:mail" class="text-lg"></iconify-icon> Questions?' +
    '</div>' +
    '<p class="mt-1 text-xs text-white/70 leading-snug">For any questions about rooms or bookings, write to us — we\'ll get back to you.</p>' +
    '<a id="contact-mailto" href="' + mailto + '" class="mt-3 w-full bg-white text-primary-dark font-semibold py-2 px-3 rounded-md flex items-center justify-center gap-2 text-sm hover:bg-primary-tint transition-colors">' +
      '<iconify-icon icon="lucide:send"></iconify-icon> Contact us' +
    '</a>' +
    '<a id="contact-outlook" href="' + outlook + '" target="_blank" rel="noopener" class="mt-2 flex items-center justify-center gap-1.5 text-xs text-white/70 hover:text-white transition-colors">' +
      '<iconify-icon icon="lucide:external-link"></iconify-icon> Open in Outlook Web' +
    '</a>' +
    '<div class="mt-2 text-[11px] text-white/50 text-center select-all">' + EMAIL + '</div>';

  aside.appendChild(card);
})();