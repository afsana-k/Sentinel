"""Sender check for the email scanner: was this email really sent by the address it shows?

The mail service that RECEIVED an email (Gmail, Outlook...) tests SPF, DKIM and DMARC and writes the answer in
the email's hidden headers. We read that answer; nothing is looked up online and no key is needed.
  - A sender can write a fake "all passed" line into their own email, so the answer is only believed when it
    carries the name of the server that received the email.
  - A pass proves the address, not honesty: scammers can pass with a domain of their own. It never lowers a score.
  - Only domains are returned, never full addresses, because results are kept in the scan history.
"""
import re
from email import message_from_string, message_from_bytes
from email.header import decode_header, make_header
from email.utils import parseaddr

from official_links import OFFICIAL, OFFICIAL_HOSTS

FREE_MAIL = {
    "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "ymail.com",
    "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "gmx.net", "mail.com", "mail.ru",
    "yandex.com", "yandex.ru", "zohomail.com", "tutanota.com",
}
# company names scammers like to use -> the domains those companies really send from.
# "amazon.ae" style addresses (the bare name plus a country ending) are accepted for all of them.
BRANDS = {
    "paypal": {"paypal.com"}, "apple": {"apple.com", "icloud.com"}, "amazon": {"amazon.com", "amazonaws.com"},
    "microsoft": {"microsoft.com", "microsoftonline.com", "office.com"}, "google": {"google.com", "youtube.com"},
    "netflix": {"netflix.com"}, "instagram": {"instagram.com", "facebookmail.com", "meta.com"},
    "facebook": {"facebook.com", "facebookmail.com", "meta.com"}, "whatsapp": {"whatsapp.com", "meta.com"},
    "linkedin": {"linkedin.com"}, "dhl": {"dhl.com"}, "fedex": {"fedex.com"}, "aramex": {"aramex.com"},
    "etisalat": {"etisalat.ae", "eand.com"}, "emirates nbd": {"emiratesnbd.com"}, "adcb": {"adcb.com"},
    "emirates post": {"emiratespost.ae"}, "dubai police": {"dubaipolice.gov.ae"},
}
# different names for the same mail service
SAME_SERVICE = [{"google.com", "gmail.com", "googlemail.com"}, {"icloud.com", "me.com", "mac.com", "apple.com"},
                {"outlook.com", "hotmail.com", "office365.com", "microsoft.com"}]
KEEP = ("From", "Reply-To", "Return-Path")
RAW_START = re.compile(r"(?im)^(delivered-to|return-path|received|authentication-results|x-received|arc-seal|dkim-signature):")


def org_domain(host):
    """mail.shop.co.uk -> shop.co.uk"""
    parts = str(host or "").lower().strip(" .<>[]\"'").split(".")
    if len(parts) < 2 or not all(re.fullmatch(r"[\w-]+", p) for p in parts):
        return ""
    n = 3 if len(parts) > 2 and len(parts[-1]) == 2 and parts[-2] in {
        "co", "com", "org", "net", "gov", "ac", "edu", "sch", "mil", "or", "ne"} else 2
    return ".".join(parts[-n:])


def _decoded(value):
    try:
        return str(make_header(decode_header(str(value or ""))))
    except Exception:
        return str(value or "")


def _address(value):
    """(shown name, domain) of a From / Reply-To line. The address is read before decoding, so an encoded name can't fake it."""
    raw = re.sub(r"\s+", " ", str(value or ""))
    name, addr = parseaddr(raw)
    if "@" not in addr:
        found = re.findall(r"<([^<>\s]+@[^<>\s]+)>", raw) or re.findall(r"[^\s<>\"',;]+@[^\s<>\"',;]+", raw)
        addr = found[-1] if found else ""
        name = raw.replace(f"<{addr}>", "").strip(' "') if addr and addr != raw.strip() else ""
    return _decoded(name).strip(), addr.rsplit("@", 1)[-1].lower().strip(".> ") if "@" in addr else ""


def compact(headers):
    """The few header lines this check needs, small enough to travel with the converted text."""
    msg = message_from_bytes(headers) if isinstance(headers, bytes) else message_from_string(str(headers))
    out, answers, hops = [], 0, 0
    for key, value in msg.items():
        low, value = key.lower(), re.sub(r"\s+", " ", str(value)).strip()
        if key.title() in KEEP:
            out.append(f"{key.title()}: {value[:400]}")
        elif low == "authentication-results" and answers < 5:
            answers += 1
            out.append(f"Authentication-Results: {value[:1000]}")
        elif low == "received" and hops < 6:
            by = re.search(r"\bby\s+([\w.:-]+)", value)
            if by:
                hops += 1
                out.append(f"Received: by {by.group(1)[:200]}")
    return "\n".join(out)


def split_original(text):
    """A pasted full original ("Show original" in Gmail) -> the raw email; None for ordinary text."""
    text = str(text or "").lstrip("\ufeff \r\n\t")
    if re.match(r"(?i)(original message|message id\b)", text):   # Gmail's summary table was copied too
        m = RAW_START.search(text[:6000])
        text = text[m.start():] if m else ""
    top = re.split(r"\r?\n[ \t]*\r?\n", text, maxsplit=1)[0]
    if re.match(r"[A-Za-z][\w-]*:", text) and RAW_START.search(top) and re.search(r"(?im)^from:", top):
        return text
    return None


def _top_lines(text):
    """From / Reply-To typed or copied at the very top of ordinary text."""
    out = []
    for line in str(text or "").strip().splitlines()[:8]:
        if re.match(r"(?i)(from|reply-to):", line):
            out.append(line.strip()[:400])
        elif not re.match(r"[A-Za-z][\w -]{0,20}:", line):
            break
    return "\n".join(out)


def _answers(msg):
    """SPF / DKIM / DMARC as written by the server that received the email; {} when that can't be trusted."""
    receiver = ""
    for r in msg.get_all("Received") or []:
        by = re.search(r"\bby\s+([\w.:-]+)", str(r))
        host = by.group(1) if by else ""
        if re.search(r"[a-z]", host, re.I) and ":" not in host and org_domain(host):
            receiver = org_domain(host)   # the newest line that names a server
            break
    if not receiver:
        return {}
    family = next((s for s in SAME_SERVICE if receiver in s), {receiver})
    found = {}
    for value in msg.get_all("Authentication-Results") or []:
        value = re.sub(r'"[^"]*"', "", re.sub(r"\s+", " ", str(value)))
        while re.search(r"\([^()]*\)", value):
            value = re.sub(r"\([^()]*\)", "", value)
        parts = [p.strip() for p in value.split(";")]
        if "=" in parts[0]:                      # Outlook leaves its own name out
            if receiver != "outlook.com":
                continue
        elif org_domain(parts[0].split(" ")[0] if parts[0] else "") not in family:
            continue                             # written by someone else, maybe by the sender
        for p in parts:
            m = re.match(r"(spf|dkim|dmarc)=(\w+)", p, re.I)
            if not m:
                continue
            kind, answer = m.group(1).lower(), m.group(2).lower()
            who = re.search(r"smtp\.mailfrom=(\S+)" if kind == "spf" else r"header\.(?:d|i)=(\S+)", p, re.I)
            found.setdefault(kind, []).append((answer, org_domain(who.group(1).rsplit("@", 1)[-1]) if who else ""))
    return found


def _real_brand_domain(brand, domain):
    org = org_domain(domain)
    return org in BRANDS[brand] or domain in BRANDS[brand] or org.split(".")[0] == brand.replace(" ", "")


def _name_brand(name):
    low = re.sub(r"\s+", " ", name.lower()).strip(" '\"")
    return next((b for b in BRANDS if re.match(rf"(the )?{re.escape(b)}\b", low)), None)


def _lookalike(domain):
    """paypal-alerts.com, paypa1.com, instagram.com.evil.net -> the company it imitates"""
    for brand in BRANDS:
        if _real_brand_domain(brand, domain):
            return None
    for brand in BRANDS:
        plain = brand.replace(" ", "")
        for label in domain.split(".")[:-1]:
            for piece in [label.replace("-", "")] + label.split("-"):
                if piece == plain or (len(plain) > 4 and piece != plain and
                                      piece.translate(str.maketrans("0135", "oles")).replace("rn", "m").replace("vv", "w") == plain):
                    return brand
    return None


def check(headers=None, text=""):
    """Sender details for one email, plus how much they add to the risk score (points) and the lowest score allowed (floor)."""
    if not (headers and headers.strip()):
        headers = _top_lines(text)
    msg = message_from_string(headers or "")
    name, domain = _address(msg.get("From"))
    if not domain:
        return {"status": "none", "points": 0.0, "floor": 0.0}
    org = org_domain(domain)
    found = _answers(msg)

    def result(kind):
        answers = [a for a, _ in found.get(kind, [])]
        return "pass" if kind == "dkim" and "pass" in answers else (answers[0] if answers else None)

    own_pass = any(a == "pass" and d and d == org for k in ("spf", "dkim") for a, d in found.get(k, []))
    dmarc = result("dmarc")
    if not found:
        status = "unknown"
    elif dmarc == "pass" or (dmarc != "fail" and own_pass):
        status = "passed"
    elif dmarc == "fail" or result("spf") == "fail":
        status = "failed"
    else:
        status = "unproven"

    points = floor = 0.0
    free = org in FREE_MAIL
    official = org in OFFICIAL or org in {org_domain(h) for h in OFFICIAL_HOSTS} and not free
    if status == "failed":
        floor = 0.60 if official else 0.35

    # the shown name says one thing, the address another
    shown = re.search(r"@([\w-]+(?:\.[\w-]+)+)", name)
    shown = org_domain(shown.group(1)) if shown and " via " not in name.lower() else ""
    name_domain = shown if shown and shown != org else None
    brand = _name_brand(name)
    fake_brand = brand if brand and not _real_brand_domain(brand, domain) else None
    lookalike = _lookalike(domain)
    if name_domain or lookalike or (fake_brand and free):
        points += 0.40
    elif fake_brand:
        points += 0.25

    _, reply = _address(msg.get("Reply-To"))
    reply_org = org_domain(reply)
    reply_other = reply_org if reply_org and reply_org != org else None
    reply_risky = bool(reply_other and reply_org in FREE_MAIL and not free)
    if reply_risky:
        points += 0.25

    return {
        "status": status, "domain": domain, "freeMail": free, "official": bool(official),
        "spf": result("spf"), "dkim": result("dkim"), "dmarc": dmarc,
        "nameDomain": name_domain, "nameBrand": fake_brand, "lookalike": lookalike,
        "replyDomain": reply_other, "replyRisky": reply_risky,
        "points": round(points, 2), "floor": floor,
    }


def apply_to_score(score, sender):
    """The sender check can only raise the risk score."""
    return max(score, min(max(score + sender["points"], sender["floor"]), 1.0))
