.PHONY: help build check-deploy deploy-web recovery-demo

help:
	@echo 'make recovery-demo  Build the offline dummy-word keyboard demo'
	@echo 'make deploy-web     Test and publish apps/web to the linked Vercel project'
	@echo 'make build          Regenerate theme, model and pinned signer locally'

# Static HTML, JS and CSS edits need no build. Only record generated inputs
# after the signer matches the reviewed version in tools/web_package.py.
build:
	sh tools/theme.sh
	python3 recovery/drill/demo.py --web
	python3 tools/web_package.py
	@shasum -a 256 apps/shared/*.in apps/shared/theme.json apps/shared/pixel-grid.txt \
	  recovery/drill/demo.py recovery/drill/ikdrill.py recovery/drill/ikdrill_words.py apps/web/practice-prompts.js \
	  apps/signer/*.py apps/signer/intro.inc apps/signer/wedgie.json \
	  model/device.js model/wedgie.bin model/wedgie.json model/build.sh model/package-lock.json \
	  tools/mark.cjs tools/web_package.py tools/previous-web-releases.json \
	  apps/web/model.mjs apps/web/release.mjs > tools/deploy.sha256

check-deploy:
	@shasum -a 256 -c -s tools/deploy.sha256 || { echo 'Generated inputs changed. Review the build instructions and run make build.'; exit 1; }
	@node --test tests/web*.test.mjs

deploy-web: check-deploy
	@test -f apps/web/.vercel/project.json || { echo 'Link apps/web to the intended Vercel project first.'; exit 1; }
	cd apps/web && vercel deploy --prod --yes

recovery-demo:
	python3 recovery/drill/demo.py
