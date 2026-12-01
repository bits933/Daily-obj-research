Each worker writes a JSON file: {"worker": "<id>", "platform_scope": "...", "queries_run": [...], "records": [ ... ]}
Record fields:
- feature: short canonical name of the case-integrated accessory/feature (e.g. "card wallet", "kickstand", "MagSafe magnets", "lanyard / crossbody strap", "AirTag slot")
- category: one of [storage, stand_mount, grip_carry, power_charging, protection, camera, audio, tools_utility, tech_smart, health_safety, aesthetic_personal, other]
- platform: where the voice came from (reddit, amazon, youtube, tiktok, kickstarter, etsy, x_twitter, forum, blog_review, quora, survey, patent, etc.)
- source_url
- evidence: <=30-word paraphrase or short quote of what people said
- signal: want | praise | complaint | idea
- weight: integer 1-5, how strongly/widely echoed in that source (1=single person, 5=highly upvoted/many people agreeing)
