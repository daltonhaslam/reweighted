// The site's name and address in one place. A rename is this file plus the <title> and meta tags in index.html.
export const SITE_NAME = "Reweighted";
export const SITE_URL = "https://reweighted.vercel.app";

// The two tables' labels for fmt.estNote. Other year labels in generated text and in index.html are literal (see
// README, annual refresh).
export const FY_FROM = "FY2026";
export const FY_TO = "FY2027";

const FORM = "https://docs.google.com/forms/d/e/1FAIpQLSekdB41siZs44_4gLNBGD2OqalK2TGNk7o8Q0bHl20ggYBy_Q/viewform";
export const FEEDBACK_URL = FORM + "?entry.2047320042=" + encodeURIComponent(SITE_NAME) +
  "&entry.1326474028=" + encodeURIComponent(SITE_URL);
