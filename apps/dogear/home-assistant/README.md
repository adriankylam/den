# Dogear for Home Assistant

Shows one Dogear to-do list in Home Assistant as a to-do entity. Dogear holds the items:
adding, changing, ticking off or deleting one in Home Assistant does it in Dogear at once, and
changes made in Dogear show in Home Assistant within a minute.

## Install

1. Copy `custom_components/dogear` into the `custom_components` folder beside Home Assistant's
   `configuration.yaml` (make that folder if it isn't there), then restart Home Assistant.
2. In Dogear on the web: Settings › Devices and API keys › Make an API key › **Use one to-do list**,
   and pick the list. The key reaches only that list.
3. In Home Assistant: Settings › Devices & services › Add integration › **Dogear**, and paste the key.

For another list, make another key and add the integration again. Collections inside the list
aren't included. Ticked items show for a day.

## Tests

`tests/test_dogear.py` runs the add-on in Home Assistant's own test kit against a local Dogear.
It isn't part of the repo's checks: see the top of the file.
