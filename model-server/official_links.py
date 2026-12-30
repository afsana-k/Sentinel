"""Links inside emails: tidy them up, and recognise ones that really are on a company's own site.

Real emails from Instagram, banks or shops have long links full of codes, which the link model
often mistakes for phishing. A link is "official" only when its true host is on the list below.
"""
import re
from urllib.parse import urlparse

# Company sites where the public cannot make pages of their own (any subdomain counts).
OFFICIAL = {
    "instagram.com", "meta.com", "facebookmail.com", "paypal.com", "apple.com", "netflix.com",
    "openai.com", "chatgpt.com", "anthropic.com", "claude.ai", "stripe.com", "emirates.com", "noon.com",
    "etisalat.ae", "du.ae", "adcb.com", "bankfab.com", "emiratesnbd.com", "u.ae", "dubaipolice.gov.ae",
}
# Sites that also host other people's pages, files or forms: only these exact hosts count.
OFFICIAL_HOSTS = {
    "facebook.com", "www.facebook.com", "linkedin.com", "www.linkedin.com", "x.com", "twitter.com",
    "whatsapp.com", "www.whatsapp.com", "faq.whatsapp.com", "amazon.com", "www.amazon.com", "amazon.ae", "www.amazon.ae",
    "microsoft.com", "www.microsoft.com", "account.microsoft.com", "support.microsoft.com",
    "login.microsoftonline.com", "login.live.com",
    "accounts.google.com", "myaccount.google.com", "support.google.com", "policies.google.com",
}
# An official address that sends the visitor on to another site is not proof of anything.
FORWARDER = re.compile(r"^(l|lm|link|links|click|r|go|redirect|out)\.|/(l\.php|url|redir(ect)?|safety/go|linkshim|flx/warn)\b", re.I)
OTHER_SITE = re.compile(r"(https?(:|%3a|%253a)|=(//|%2f%2f)|=www\.)", re.I)


def clean_link(url):
    """Drop punctuation that belongs to the sentence, not the link: "(https://a.com/b)." -> https://a.com/b"""
    while url:
        last = url[-1]
        if last in ".,;:!?'\"*" or (last in ")]}" and url.count(last) > url.count("([{"[")]}".index(last)])):
            url = url[:-1]
        else:
            break
    return url


def is_official(url):
    """True only for an https link whose real host is a known company site and that forwards nowhere else."""
    # "\", "@", odd characters and ports are used to disguise the real host
    if re.search(r"[\\\s\x00-\x1f]", url) or not url.lower().startswith("https://"):
        return False
    try:
        p = urlparse(url)
        host = (p.hostname or "").rstrip(".")
        if "@" in p.netloc or p.port not in (None, 443) or not re.fullmatch(r"[a-z0-9.-]+", host):
            return False
    except ValueError:
        return False
    if FORWARDER.search(host) or FORWARDER.search(p.path) or OTHER_SITE.search(url[8:]):
        return False
    return host in OFFICIAL_HOSTS or any(host == d or host.endswith("." + d) for d in OFFICIAL)


def forwards_elsewhere(url):
    """True when a link is disguised ("@", "\\") or carries another web address it may send the visitor to."""
    if re.search(r"[\\\s\x00-\x1f]", url):
        return True
    p = urlparse(url)
    return "@" in p.netloc or bool(FORWARDER.search(p.path) or OTHER_SITE.search(url.split("://", 1)[-1]))
