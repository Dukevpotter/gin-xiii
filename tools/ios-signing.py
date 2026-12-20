#!/usr/bin/env python3
"""Sets up App Store signing on the GitHub Mac using the App Store Connect API key.

Each run: replaces the CI distribution certificate, makes sure the bundle ID has
Sign in with Apple, makes a fresh App Store provisioning profile named
"GinXIII AppStore CI", and installs the certificate (temp keychain) and profile.

Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH, RUNNER_TEMP
"""
import base64, datetime, json, os, plistlib, subprocess, sys, time, urllib.error, urllib.request

import jwt
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography.x509.oid import NameOID

BUNDLE = "com.apotheosis.ginxiii"
PROFILE_NAME = "GinXIII AppStore CI"
API = "https://api.appstoreconnect.apple.com/v1"
TMP = os.environ.get("RUNNER_TEMP", "/tmp")

key = open(os.environ["ASC_KEY_PATH"]).read()


def token():
    now = int(time.time())
    return jwt.encode({"iss": os.environ["ASC_ISSUER_ID"], "iat": now, "exp": now + 900, "aud": "appstoreconnect-v1"},
                      key, algorithm="ES256", headers={"kid": os.environ["ASC_KEY_ID"], "typ": "JWT"})


def call(method, path, body=None, ok=(200, 201, 204)):
    url = path if path.startswith("http") else API + path
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body else None,
                                 headers={"Authorization": "Bearer " + token(), "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req) as r:
            data = r.read()
            return r.status, (json.loads(data) if data else {})
    except urllib.error.HTTPError as e:
        data = e.read().decode()
        if e.code in ok:
            return e.code, {}
        return e.code, {"error": data}


def must(method, path, body=None):
    code, data = call(method, path, body)
    if code not in (200, 201, 204):
        sys.exit(f"{method} {path} failed {code}: {data.get('error', '')[:800]}")
    return data


# 1. Bundle ID + Sign in with Apple capability
b = must("GET", f"/bundleIds?filter[identifier]={BUNDLE}&limit=5")["data"]
b = [x for x in b if x["attributes"]["identifier"] == BUNDLE][0]
bid = b["id"]
caps = must("GET", f"/bundleIds/{bid}/bundleIdCapabilities")["data"]
if not any(c["attributes"]["capabilityType"] == "APPLE_ID_AUTH" for c in caps):
    code, d = call("POST", "/bundleIdCapabilities", {"data": {"type": "bundleIdCapabilities",
        "attributes": {"capabilityType": "APPLE_ID_AUTH",
                       "settings": [{"key": "APPLE_ID_AUTH_APP_CONSENT", "options": [{"key": "PRIMARY_APP_CONSENT"}]}]},
        "relationships": {"bundleId": {"data": {"type": "bundleIds", "id": bid}}}}})
    print("Sign in with Apple capability:", code, d.get("error", "")[:300])
else:
    print("Sign in with Apple capability: already on")

# Push notifications capability
caps = must("GET", f"/bundleIds/{bid}/bundleIdCapabilities")["data"]
if not any(c["attributes"]["capabilityType"] == "PUSH_NOTIFICATIONS" for c in caps):
    code, d = call("POST", "/bundleIdCapabilities", {"data": {"type": "bundleIdCapabilities",
        "attributes": {"capabilityType": "PUSH_NOTIFICATIONS"},
        "relationships": {"bundleId": {"data": {"type": "bundleIds", "id": bid}}}}})
    print("Push capability:", code, d.get("error", "")[:300])
else:
    print("Push capability: already on")

# 2. Fresh distribution certificate (revoke earlier ones so the account never hits Apple's limit)
for c in must("GET", "/certificates?limit=200")["data"]:
    if c["attributes"]["certificateType"] in ("DISTRIBUTION", "IOS_DISTRIBUTION"):
        code, _ = call("DELETE", f"/certificates/{c['id']}")
        print("revoked old distribution certificate", c["id"], code)

pk = rsa.generate_private_key(public_exponent=65537, key_size=2048)
csr = x509.CertificateSigningRequestBuilder().subject_name(x509.Name([
    x509.NameAttribute(NameOID.COMMON_NAME, "Gin XIII CI"),
    x509.NameAttribute(NameOID.EMAIL_ADDRESS, "duke@apotheosisconsulting.io")])).sign(pk, hashes.SHA256())
csr_pem = csr.public_bytes(serialization.Encoding.PEM).decode()
cert = must("POST", "/certificates", {"data": {"type": "certificates",
    "attributes": {"certificateType": "DISTRIBUTION", "csrContent": csr_pem}}})["data"]
cert_id = cert["id"]
der = base64.b64decode(cert["attributes"]["certificateContent"])
xc = x509.load_der_x509_certificate(der)
print("new certificate", cert_id, xc.subject.rfc4514_string())

pw = base64.urlsafe_b64encode(os.urandom(18)).decode()
p12 = pkcs12.serialize_key_and_certificates(b"Gin XIII CI", pk, xc, None,
                                            serialization.PrivateFormat.PKCS12.encryption_builder().kdf_rounds(50000)
                                            .key_cert_algorithm(pkcs12.PBES.PBESv1SHA1And3KeyTripleDESCBC)
                                            .hmac_hash(hashes.SHA1()).build(pw.encode()))  # legacy format macOS can import
p12_path = os.path.join(TMP, "dist.p12")
open(p12_path, "wb").write(p12)

# 3. Fresh App Store profile
for p in must("GET", f"/profiles?filter[name]={urllib.request.quote(PROFILE_NAME)}&limit=50")["data"]:
    call("DELETE", f"/profiles/{p['id']}")
prof = must("POST", "/profiles", {"data": {"type": "profiles",
    "attributes": {"name": PROFILE_NAME, "profileType": "IOS_APP_STORE"},
    "relationships": {"bundleId": {"data": {"type": "bundleIds", "id": bid}},
                      "certificates": {"data": [{"type": "certificates", "id": cert_id}]}}}})["data"]
content = base64.b64decode(prof["attributes"]["profileContent"])
uuid = prof["attributes"]["uuid"]
for d in ["~/Library/MobileDevice/Provisioning Profiles", "~/Library/Developer/Xcode/UserData/Provisioning Profiles"]:
    d = os.path.expanduser(d)
    os.makedirs(d, exist_ok=True)
    open(os.path.join(d, uuid + ".mobileprovision"), "wb").write(content)
print("installed profile", PROFILE_NAME, uuid)

# 4. Temp keychain with the certificate
kc = os.path.join(TMP, "ci.keychain-db")
kpw = base64.urlsafe_b64encode(os.urandom(18)).decode()
def sh(*a):
    subprocess.run(a, check=True)
subprocess.run(["security", "delete-keychain", kc], capture_output=True)
sh("security", "create-keychain", "-p", kpw, kc)
sh("security", "set-keychain-settings", "-lut", "21600", kc)
sh("security", "unlock-keychain", "-p", kpw, kc)
sh("security", "import", p12_path, "-P", pw, "-A", "-t", "cert", "-f", "pkcs12", "-k", kc)
sh("security", "set-key-partition-list", "-S", "apple-tool:,apple:,codesign:", "-s", "-k", kpw, kc)
existing = subprocess.run(["security", "list-keychains", "-d", "user"], capture_output=True, text=True).stdout
sh("security", "list-keychains", "-d", "user", "-s", kc, *[x.strip().strip('"') for x in existing.split() if x.strip()])
subprocess.run(["security", "find-identity", "-v", "-p", "codesigning", kc])
os.remove(p12_path)

# Export options for manual signing
plistlib.dump({"method": "app-store-connect", "destination": "upload", "teamID": os.environ.get("TEAM_ID", "FNGR78S4KN"),
               "signingStyle": "manual", "signingCertificate": "Apple Distribution",
               "provisioningProfiles": {BUNDLE: PROFILE_NAME}, "uploadSymbols": True, "manageAppVersionAndBuildNumber": False},
              open(os.path.join(TMP, "ExportOptions.plist"), "wb"))
print("SIGNING_READY")
