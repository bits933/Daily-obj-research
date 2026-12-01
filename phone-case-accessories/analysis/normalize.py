"""Map free-form worker feature names to canonical feature clusters.

Rules are ordered: the first regex that matches the lowercase feature name wins.
Each canonical entry: (canonical_name, category, regex).
Records whose feature is a meta-observation (not a case feature) map to None.
"""
import re

META = r"caseless|case users|brand loyalty|women want|owning multiple|single case per phone|see case in person|spigen as preferred|subscription monthly|budget amazon|premium price|price sensitivity|free-us-shipping|search interest|buyer growth|case use on iphone|protective case usage|frequently swappable|durability of cheap|protection adequacy of trendy|print quality|photo insert gap|no case because|going caseless|budget-friendly|very cheap flip|hard/tough and gel|tpu case material|social media-driven|wallet case gaining fastest|collab limited|pinterest x casetify|pinterest girl|brand collab|isopod|ugly / intentionally|body-part case|gun-shaped|food-shaped|lip-gloss-shaped|hand-shaped|yellow duck|shoe-?shaped|case in general|foldable cases|breakout new case brand|beats audio|fashion collabs|limited case choices|single point of failure|phone as anchor|design concern"

RULES = [
    # ---- unusual / novel clusters first (so they don't fall into broad buckets)
    ("Phone magnifier", "tools_utility", r"magnifier"),
    ("Weather meter", "tech_smart", r"weather meter"),
    ("Phone cleaning kit / port cleaner", "health_safety", r"cleaning"),
    ("Glow-in-the-dark / high-visibility case", "aesthetic_personal", r"glow-in|bright phone case|visibility"),
    ("EMF shielding", "health_safety", r"\bemf\b"),
    ("Breathalyzer", "health_safety", r"breath"),
    ("Self-defense (taser / pepper spray)", "health_safety", r"taser|stun gun|pepper spray"),
    ("Lighter built in", "tools_utility", r"lighter"),
    ("Vape pen slot", "other", r"vape"),
    ("Perfume / scent reservoir", "aesthetic_personal", r"perfume|\bscent|fragrance"),
    ("Drone / detachable camera", "camera", r"drone|detachable cameras"),
    ("Second phone on case back", "tech_smart", r"second android|android phone inside"),
    ("Living terrarium", "aesthetic_personal", r"terrarium"),
    ("Candy dispenser", "other", r"candy"),
    ("Hand warmer", "health_safety", r"hand-warmer|hand warmer"),
    ("Anti-surveillance / kill switch", "tech_smart", r"surveillance|kill switch|sensor probes"),
    ("Airbag / auto-deploy bumpers", "protection", r"airbag|spring-loaded|drop-deploy"),
    ("Thermal camera", "camera", r"thermal"),
    ("Vitals / health sensors", "health_safety", r"vitals"),
    ("Medical ID card / emergency access", "health_safety", r"medical id|emergency/medical"),
    ("GPS tracker pocket (dementia)", "health_safety", r"gps tracker|wandering|dementia"),
    ("Tactile / braille accessibility", "health_safety", r"tactile raised|tactile guide|braille|keypad case"),
    ("Accidental-press button guard", "protection", r"side-button guard"),
    ("Tape measure / flashlight", "tools_utility", r"tape measure|flashlight|sos modes"),
    ("SIM tray tool & SIM storage", "storage", r"\bsim\b"),
    ("Passive sound amplifier", "audio", r"amplif|horn|hearing"),
    ("Built-in speaker", "audio", r"speaker"),
    ("Ring light / selfie light", "camera", r"ring light|light panel|led light|sound-reactive|lights react|notification glow"),
    ("Rear selfie display (AMOLED)", "tech_smart", r"selfie (display|screen)|rear amoled|rear oled|oled display|rear-facing selfie|magnetic selfie"),
    ("E-ink second screen", "tech_smart", r"e[- ]?ink|e-paper|second screen|second display|design changeable via app"),
    ("Physical keyboard", "tech_smart", r"keyboard|real tactile keys|typecase"),
    ("Game controller / triggers", "tech_smart", r"game|gaming|trigger|joystick|controller|shoulder buttons"),
    ("Cooling fan / heat dissipation", "power_charging", r"cool|heat|peltier|thermoelectric|\bfan\b"),
    ("Solar charging", "power_charging", r"solar"),
    ("microSD / storage slot", "tech_smart", r"microsd|sd card"),
    ("Retractable charging cable", "power_charging", r"retractable (charging|usb)|retractable cable|built-in retractable|retractable cord"),
    ("Built-in wall plug / charging prongs", "power_charging", r"wall charger|wall-plug|charging prongs|prong"),
    ("UV sanitizer / antimicrobial", "health_safety", r"uv|sanitiz|antimicrobial|disinfect|copper|sterili|hospital-grade|wipe-clean"),
    ("Voice recorder / AI button", "tech_smart", r"voice record|ai voice"),
    ("NFC business card", "tech_smart", r"nfc digital|business card|nfc card sharing"),
    ("Modular / swappable add-ons", "tech_smart", r"modular|swappable top|snap-on utility|detachable blades|removable back plate|swappable back|interchangeable backs|add-on slots"),
    ("Cutouts & button feel", "other", r"easy on/off|cutout|anchor tab|unobstructed|removal ease|case removal"),
    ("Mount compatibility (car/bike)", "stand_mount", r"\bois\b"),
    ("Camera lens cover / lens kit", "camera", r"lens kit|slide cover|sliding (lens )?cover|lens cover|camera cover|camera protection"),
    ("Camera grip / creator rig", "camera", r"camera grip|creator|cage|shutter grip|shutter button grip"),
    ("Camera Control / shutter button", "camera", r"bluetooth remote|camera remote|camera control|shutter|action button|conductive button|touch-sensitive|keyboard shortcuts"),
    ("Built-in screen protector", "protection", r"screen protect|screen protection|stacking protector|glass screen|built-in screen"),
    ("Grip texture / anti-slip", "grip_carry", r"anti-slip|textur|ridged|slippery"),
    ("Multi-tool / bottle opener", "tools_utility", r"multi-?tool|bottle|screwdriver|blade|tool"),
    ("Lip gloss / lip balm holder", "aesthetic_personal", r"lip (gloss|balm|product)|lip gloss|lip balm"),
    ("Mirror", "aesthetic_personal", r"mirror"),
    ("Privacy screen", "protection", r"privacy"),
    ("Antenna boost", "tech_smart", r"antenna"),
    ("Hidden storage compartment", "storage", r"hidden|compartment|pocketbuddy|istash|\bpill"),
    ("Earbud / AirPods / cable storage", "storage", r"airpods storage|earbud|cord wrap"),
    ("Memento / photo / flower insert", "aesthetic_personal", r"photo|flower|memento|trinket|polaroid|pet|photocard|insert"),
    ("Charms & beaded straps", "aesthetic_personal", r"charm|beaded|bead|pearl|crystal|y2k|deco|\bbling|rhinestone|sanrio|hello kitty"),
    # ---- AirTag / tracking
    ("Card wallet / card slots", "storage", r"wallet|id window"),
    ("AirTag / Find My tracker", "tech_smart", r"airtag|find my|tracker|tracking"),
    # ---- power
    ("Battery case / power bank", "power_charging", r"batter|power bank|charges airpods|ixtra"),
    ("Wireless / Qi charging pass-through", "power_charging", r"wireless charging|qi |qi/|qi2 magnetic accessories|charging compat"),
    # ---- magnets
    ("MagSafe / Qi2 magnets", "tech_smart", r"magsafe(?!.*(wallet|kickstand|grip|stand|lip|mirror|card))|qi2 magnets|magnetic (attachment|ring|mounts|accessor)|magnetic detachable|magnet"),
    # ---- stands
    ("Kickstand / built-in stand", "stand_mount", r"kickstand|kick-out|\bstands?\b|telescopic|flap doubles"),
    ("Tripod / cold-shoe / lens mount", "camera", r"tripod|cold shoe|cold shoes|lens mount|1/4-20|suction"),
    ("Mount compatibility (car/bike)", "stand_mount", r"mount|clamp|vibration"),
    # ---- storage
    ("Card wallet / card slots", "storage", r"card|wallet|cash|pass case|ic/transit|bus pass|coin|id slot|rfid|pouch|purse|folio|flip"),
    ("Key holder", "storage", r"\bkey"),
    ("Pen / stylus / S Pen holder", "storage", r"pen holder|stylus|s pen"),
    # ---- carry
    ("Crossbody strap / lanyard", "grip_carry", r"lanyard|crossbody|strap|sling|chain|necklace|tether|neck|wristlet|wrist|badge reel|eyelet|string|armband|paracord|carabiner|shoulder"),
    ("Grip ring / PopSocket-style grip", "grip_carry", r"ring|pop|grip|griptok|tok|finger|loop|handle"),
    ("Belt clip / holster", "grip_carry", r"belt|holster|clip"),
    # ---- camera
    ("Camera Control / shutter button", "camera", r"bluetooth remote|camera remote|camera control|shutter|action button|conductive button|touch-sensitive|keyboard shortcuts"),
    ("Camera lens cover / protection", "camera", r"lens cover|camera protection|camera-hole|lens"),
    ("Camera grip / creator rig", "camera", r"camera grip|creator|cage"),
    # ---- protection
    ("Built-in screen protector", "protection", r"screen protect|screen protection|stacking protector|glass screen|built-in screen"),
    ("Waterproof / dustproof", "protection", r"waterproof|dive|snorkel|weather|floating"),
    ("Drop / shock protection", "protection", r"drop|shock|rugged|military|impact|bumper|protect|durab|scratch|tough|raised bezel|extreme temperature|insulation|port cover|square case"),
    ("Anti-yellowing clear case", "aesthetic_personal", r"yellow"),
    ("Sustainable / biodegradable material", "other", r"sustainab|biodegrad|compost|recycl|plant-based|eco|vegan|cactus|leather"),
    ("Slim / lightweight profile", "protection", r"slim|bulk reduction|thin|lightweight|minimal|bare phone|low-profile"),
    ("Cutouts & button feel", "other", r"cutout|button|ports|easy on/off|fit|anchor tab"),
    ("Grip texture / anti-slip", "grip_carry", r"anti-slip|textur|ridged|slippery|silicone"),
    ("Personalization / design", "aesthetic_personal", r"design|custom|personaliz|initials|color|colour|pastel|pink|bow|coquette|aesthetic|glossy|embroider|character|look|finish|artist|iridescent|wavy|graphic|canvas|bubble|cute"),
]

_compiled = [(n, c, re.compile(p)) for n, c, p in RULES]
_meta = re.compile(META)


def canonical(feature: str):
    f = feature.lower().strip()
    if _meta.search(f):
        return None, None
    for name, cat, rx in _compiled:
        if rx.search(f):
            return name, cat
    return "UNMAPPED:" + f, "other"
