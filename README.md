# Puzzle Maker

An interactive jigsaw puzzle website. The admin chooses which images are playable and how many pieces each one is cut into; players drag the jigsaw pieces back into place.

## Structure

```
index.html        page layout
style.css         styles (mobile, tablet and desktop)
script.js         puzzle logic, admin panel, storage
assets/
  images/         template puzzle images
  manifest.json   lets phones open it full screen from the home screen
```

## Admin

- Open the **Admin** tab (default PIN `1234`, change it in Settings).
- Templates start hidden — click **Show to players** to publish one.
- Pick the **Pieces** for each puzzle (4 to 225, or a custom rows × columns).
- Upload your own images; they are stored in that browser only.

## Run locally

```
npx http-server -p 5173 .
```

Then open http://localhost:5173.
