"""Explains a link score in plain words: which clues pushed the Random Forest towards "phishing" for this link.

Every tree is followed from top to bottom. Each step changes the tree's phishing score a little, and that
change is credited to the clue the step looked at. The credits are averaged over all trees.
"""
import re
import socket

import numpy as np

_trees = {}


def _tree_arrays(model):
    if id(model) not in _trees:
        out = []
        for est in model.estimators_:
            t = est.tree_
            v = t.value[:, 0, :]
            out.append((t.children_left, t.children_right, t.feature, t.threshold, v[:, 1] / v.sum(axis=1)))
        _trees.clear()
        _trees[id(model)] = out
    return _trees[id(model)]


def credits(model, x):
    total = np.zeros(len(x))
    x32 = np.asarray(x, dtype=np.float32)
    trees = _tree_arrays(model)
    for left, right, feature, threshold, score in trees:
        node = 0
        while left[node] != -1:
            f = feature[node]
            nxt = left[node] if x32[f] <= threshold[node] else right[node]
            total[f] += score[nxt] - score[node]
            node = nxt
    return total / len(trees)


# Clues that say nearly the same thing are added together, then described with a fact about this link.
GROUPS = {
    "www": ["nb_www"],
    "length": ["length_url", "length_words_raw"],
    "host_length": ["length_hostname", "longest_word_host", "avg_word_host"],
    "path": ["nb_slash", "longest_word_path", "avg_word_path", "shortest_word_path"],
    "digits": ["ratio_digits_url", "ratio_digits_host"],
    "hyphens": ["nb_hyphens", "prefix_suffix"],
    "words": ["phish_hints"],
    "subdomains": ["nb_dots", "nb_subdomains", "abnormal_subdomain", "tld_in_subdomain"],
    "extras": ["nb_qm", "nb_eq", "nb_and", "nb_percent"],
    "brand": ["domain_in_brand", "brand_in_subdomain", "brand_in_path"],
    "ending": ["suspecious_tld"],
    "short": ["shortening_service"],
    "ip": ["ip"],
}


def _describe(group, f, url, hints):
    n = lambda k: int(f.get(k, 0))
    host = re.sub(r"^https?://", "", url, flags=re.I).split("/")[0].split("?")[0]
    if group == "www" and n("nb_www") == 0:
        return 'no "www" in the address'
    if group == "length":
        return f"the length of the link ({n('length_url')} characters)"
    if group == "host_length":
        return f"the length of the website name ({len(host)} characters)"
    if group == "path" and n("longest_word_path") > 0:
        return "the page address after the website name"
    if group == "digits" and re.search(r"\d", url):
        return f"numbers in the link ({sum(c.isdigit() for c in url)})"
    if group == "hyphens" and n("nb_hyphens") > 0:
        return f"dashes in the link ({n('nb_hyphens')})"
    if group == "words" and n("phish_hints") > 0:
        found = [h for h in hints if h in url.lower()][:3]
        return "words often used in phishing (" + ", ".join(found) + ")"
    if group == "subdomains" and n("nb_subdomains") > 0:
        return f"the number of parts in the website name ({len(host.split('.'))})"
    if group == "extras" and n("nb_qm") + n("nb_eq") > 0:
        return "extra codes after the address"
    if group == "brand" and any(f.get(k) for k in GROUPS["brand"]):
        return "a well-known company name in the link"
    if group == "ending" and f.get("suspecious_tld"):
        return f"the website ending (.{host.split('.')[-1]})"
    if group == "short" and f.get("shortening_service"):
        return "a link shortener"
    if group == "ip" and f.get("ip"):
        return "a number address instead of a website name"
    return None


def model_clues(model, names, features, url, hints, limit=3):
    """The clues that raised this link's score most, as short phrases."""
    got = credits(model, [features.get(n, 0) for n in names])
    by_name = dict(zip(names, got))
    ranked = sorted(((sum(by_name.get(n, 0) for n in members), g) for g, members in GROUPS.items()), reverse=True)
    out = []
    for amount, group in ranked:
        if amount < 0.02 or len(out) == limit:
            break
        text = _describe(group, features, url, hints)
        if text:
            out.append(text)
    return out


def _resolves(host):
    try:
        socket.getaddrinfo(host, None)
        return True
    except Exception:
        return False


def site_exists(host):
    """True / False, or None when this laptop itself is offline and it can't be known."""
    if _resolves(host):
        return True
    return False if _resolves("www.google.com") or _resolves("www.microsoft.com") else None
