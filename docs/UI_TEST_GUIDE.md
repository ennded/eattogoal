# Eat2Goal UI test guide

This guide tests every feature built so far, from the first screen to the last. Do the tests in order, from number 1 to the end.
You test with 4 made-up users, **one at a time**. Finish all tests of one user, then log out and start the next. A green box always tells you which user you are now.

How to mark a test: put an `x` in one box, like `[x] Pass`. If you could not do it, write `Not tested` and why.

## 1. Setup

You need Node 22, the Android emulator (Pixel_5) and a filled `.env` file. Use one terminal for each program.

| Program | Command (from the project folder) | How to check it is running |
|---|---|---|
| API | `npm run dev:api` | Open http://localhost:4000/api/v1/health. You see `"status":"ok"` and `"db":"connected"`. |
| Emulator | `emulator -avd Pixel_5` | `adb devices` shows `emulator-5554 device`. |
| Install the app (first time) | `adb install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk` | It prints `Success`. |
| App (Expo) | `npm run dev:mobile` | Open http://localhost:8081/status. You see `packager-status:running`. Then open Eat2Goal on the emulator. |
| Web admin | `npm run dev:web` | Open http://localhost:5173. The site loads. |

Good to know:

- **Login code:** no real SMS is sent. The code is in the yellow **DEV ONLY** box on the code screen. Tap **Fill code**.
- **Too many requests:** the API allows 100 requests in 15 minutes. If you see an error about too many requests, wait 15 minutes.
- **New code:** you can ask for a new code only after 60 seconds.
- **API address:** the app calls the address in `apps/mobile/.env` (`EXPO_PUBLIC_API_URL`). It must be your PC's Wi-Fi address now. If you change it, restart Expo.
- **Tests with the API stopped:** press `Ctrl+C` in the API terminal. After the test, run `npm run dev:api` again.
- **Web admin:** you need a user whose `role` is `admin` in the database. New users are never admins. The admin pages are in the web app: http://localhost:5173/admin.
- **Real Swiggy:** if `.env` has `INSTAMART_CLIENT=swiggy`, the Swiggy screens use a real Swiggy account. Never place an order.

## 2. User A: vegetarian, wants muscle

> **You are now: User A.** Phone **90000 00101**. If the app is logged in, first open **Profile** and tap **Log out**.

### Goals

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 1 | Open the app while logged out | "What do you want to work on?", 8 goal cards, "0 of 3 selected", and **Continue** is grey | [x] Pass [ ] Fail |
| 2 | Tap **Continue** with nothing picked | Nothing happens. You stay on this screen | [x] Pass [ ] Fail |
| 3 | Tap **Lose weight** | "1 of 3 selected". **Gain weight** says "Not with Lose weight". A note says you can pick only one | [x] Pass [ ] Fail |
| 4 | Tap **Lose weight** again, then only **More protein** | "1 of 3 selected", but **Continue** stays grey, because a main goal is needed | [ ] Pass [ ] Fail |
| 5 | Pick **Build muscle**, **More protein**, **Quick meals**, then a 4th card, **Eat on a budget** | "You can pick at most 3 goals". The 4th card is not picked | [ ] Pass [ ] Fail |
| 6 | Look at **Diabetes-friendly**, **Cholesterol care**, **PCOS care** and tap one | They say "Coming soon" and cannot be picked | [ ] Pass [ ] Fail |
| 7 | Leave only **Build muscle** and **More protein** picked, tap **Continue** | The login screen "Save your plan" opens | [ ] Pass [ ] Fail |

### Login

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 8 | Leave the phone empty, tap **Send code** | "Enter a valid 10-digit mobile number" | [ ] Pass [ ] Fail |
| 9 | Type `12345 67890`, tap **Send code** | "Enter a valid 10-digit mobile number" | [ ] Pass [ ] Fail |
| 10 | Type `90000 00101`, tap **Send code** | "Enter the code", "Sent to +91 90000 00101", and the DEV ONLY box | [ ] Pass [ ] Fail |
| 11 | Type 3 numbers only | **Verify and continue** stays grey | [ ] Pass [ ] Fail |
| 12 | Type a wrong 6-digit code, tap **Verify and continue** | "Wrong OTP. 4 attempts remaining." (one less each time) | [ ] Pass [ ] Fail |
| 13 | Tap **Change** | Back to the phone screen. The phone number is still there | [ ] Pass [ ] Fail |
| 14 | Ask for a code again for the same phone inside 60 seconds | "Please wait 60 seconds before requesting another OTP" | [ ] Pass [ ] Fail |
| 15 | Wait 60 seconds, tap **Send code**. On the code screen wait 60 seconds more, then tap **Resend code** | "A new code was sent." The timer starts again | [ ] Pass [ ] Fail |
| 16 | Tap **Fill code**, then **Verify and continue** | You are logged in. "Tell us a little about you" opens | [ ] Pass [ ] Fail |

### About you

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 17 | Tap **Continue** with nothing filled | "Choose an option" and "Enter your age" | [ ] Pass [ ] Fail |
| 18 | Pick **Male**, type age `17`, tap **Continue** | An error about age. You cannot go on (under 18 is not allowed) | [ ] Pass [ ] Fail |
| 19 | Type age `27`, tap **Continue** | "Height and weight" opens | [ ] Pass [ ] Fail |
| 20 | Tap **Continue** with nothing set | "Move the slider to set your height" and "Move the slider to set your weight" | [ ] Pass [ ] Fail |
| 21 | Set the height, tap **ft**, then **cm** | The height shows as feet and inches, then the same cm again | [ ] Pass [ ] Fail |
| 22 | Set 172 cm and 65 kg, tap **Continue** | "How active is your week?" opens | [ ] Pass [ ] Fail |
| 23 | Press the phone's back button, look, then tap **Continue** again | "Height and weight" shows again, still with 172 cm and 65 kg | [ ] Pass [ ] Fail |
| 24 | Tap **Continue** with nothing picked | "Pick how active you are" and "Pick your workout days" | [ ] Pass [ ] Fail |
| 25 | Tap **Active**, 4 workout days, **Continue** | "What do you eat?" opens | [ ] Pass [ ] Fail |
| 26 | Tap **Continue** with nothing picked | "Choose what you eat", "Pick your food style", "Pick your cooking style" | [ ] Pass [ ] Fail |
| 27 | Pick **Veg**, **North Indian**, **Home-style**, tap **Continue** | "Your home and budget" opens, with "Just me" and Rs 1,000 | [ ] Pass [ ] Fail |
| 28 | Tap **+** for people once, then **-** | "2 people" and Rs 2,000, then "Just me" and Rs 1,000 | [ ] Pass [ ] Fail |
| 29 | Lower the budget to Rs 600 | The note "This is a tight budget..." shows | [ ] Pass [ ] Fail |
| 30 | Set Rs 1,500 and 1 treat meal, tap **Continue** | "Do any of these apply to you?" opens | [ ] Pass [ ] Fail |

### Health check

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 31 | Read the list | A list of conditions, without pregnancy, because user A is male. **Yes, one or more** and **No, none of these** look the same | [ ] Pass [ ] Fail |
| 32 | Tap **No, none of these** | "One last thing" opens | [ ] Pass [ ] Fail |
| 33 | Tap **Finish** without the tick | "You must accept data processing to continue" | [ ] Pass [ ] Fail |
| 34 | Tick the box, tap **Finish** | The Plan tab opens with "No plan yet" | [ ] Pass [ ] Fail |

### Daily targets

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 35 | **Profile** tab, tap **Your daily targets** | Calories, Protein, Carbs and Fat, each with a number | [ ] Pass [ ] Fail |
| 36 | Tap the round **Back** button | Back to Profile | [ ] Pass [ ] Fail |

### Meal plan

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 37 | Open the **Plan** tab, tap **Build my week** | A plan with 7 days, a **Draft** badge, and Breakfast, Lunch, Snack and Dinner | [ ] Pass [ ] Fail |
| 38 | Look at Calories and Protein at the top | The numbers after "of" are the same as in **Your daily targets** | [ ] Pass [ ] Fail |
| 39 | Tap each of the 7 days | The meals and totals change. No meal slot is empty | [ ] Pass [ ] Fail |
| 40 | Check every meal | Vegetarian only: no egg, chicken or fish | [ ] Pass [ ] Fail |
| 41 | Check that days are not all the same | Meals change through the week | [ ] Pass [ ] Fail |

### Swap a meal

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 42 | Tap the swap arrows next to a meal | A sheet with the meal and **Swap this meal** | [ ] Pass [ ] Fail |
| 43 | Tap **X** | The sheet closes. The meal is the same | [ ] Pass [ ] Fail |
| 44 | Open it again, press the phone's back button | Only the sheet closes. You are still on the plan | [ ] Pass [ ] Fail |
| 45 | Open it again, tap **Swap this meal** | "Meal swapped to ...". The meal and day totals change | [ ] Pass [ ] Fail |
| 46 | Open the sheet for another meal, double tap **Swap this meal** fast | Only one swap happens | [ ] Pass [ ] Fail |

### Recipe

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 47 | Tap a meal (not the arrows) | The recipe: name, day, portion, kcal, protein, carbs, fat | [ ] Pass [ ] Fail |
| 48 | Compare kcal and protein with the plan | Same numbers | [ ] Pass [ ] Fail |
| 49 | Look at "Ingredients for you" | Each ingredient has an amount and the word "raw" | [ ] Pass [ ] Fail |
| 50 | Look at "How to make it" | Numbered steps, or "Steps for this dish are coming soon" | [ ] Pass [ ] Fail |
| 51 | Press the phone's back button | Back to the plan, on the same day | [ ] Pass [ ] Fail |
| 52 | Double tap a meal fast | The recipe opens once. One Back returns to the plan | [ ] Pass [ ] Fail |

### Approve

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 53 | Before approving, open the **Grocery** tab | "Approve your plan first" and **Go to Plan** | [ ] Pass [ ] Fail |
| 54 | Go back to the **Plan** tab, double tap **Approve plan** fast | The badge says **Approved**, once, with no error | [ ] Pass [ ] Fail |
| 55 | Look at the meals after approving | The swap arrows are gone. The button is **See grocery list** | [ ] Pass [ ] Fail |

### Grocery list

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 56 | Tap **See grocery list** | "Grocery list", a total in Rs, the budget line, and items under "To buy" | [ ] Pass [ ] Fail |
| 57 | Look at the items | Each has "Need ...", "Buy ..." and a price or "No price yet" | [ ] Pass [ ] Fail |
| 58 | Tap **I have this**, then **Save** with an empty amount | "Enter how much you have, or 0 if you have none." | [ ] Pass [ ] Fail |
| 59 | Type `1.2.3`, tap **Save** | "Enter a number, like 250 or 1.5." | [ ] Pass [ ] Fail |
| 60 | Type a small amount (100 g), tap **Save** | "Saved: ...". The item shows "100 g at home". The amount to buy goes down or stays the same pack | [ ] Pass [ ] Fail |
| 61 | Tap **I have this**, then **I have all of it** | The item moves to "Already at home". The total goes down | [ ] Pass [ ] Fail |
| 62 | Tap that item, type `0`, tap **Save** | "... taken off your list at home". It is under "To buy" again | [ ] Pass [ ] Fail |

### Shop links

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 63 | Tap **Find in shop** | A sheet with Blinkit, Zepto and BigBasket | [ ] Pass [ ] Fail |
| 64 | Tap **Blinkit** | Blinkit opens with a search for the item | [ ] Pass [ ] Fail |
| 65 | Go back to Eat2Goal | You are on the same grocery list | [ ] Pass [ ] Fail |
| 66 | Tap **Find in shop** again, then **Zepto**. Come back after | Zepto opens with the item in the search (it may ask you to log in) | [ ] Pass [ ] Fail |
| 67 | Tap **Find in shop** again, then **BigBasket**. Come back after | BigBasket opens with a search for the item | [ ] Pass [ ] Fail |

### Swiggy, first screen only

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 68 | On the grocery list, tap **Fill my Swiggy cart** | A screen about connecting Swiggy, with **Continue to Swiggy** | [ ] Pass [ ] Fail |
| 69 | Tap **Back** without connecting | Back to the grocery list. Nothing was sent to Swiggy | [ ] Pass [ ] Fail |

### No internet, and closing the app

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 70 | Turn on airplane mode on the emulator. Do not close the app. On the **Plan** tab, tap a meal you have not opened before | "Can't reach Eat2Goal" and **Try again**. No crash | [ ] Pass [ ] Fail |
| 71 | Turn airplane mode off, wait a few seconds, tap **Try again** | The recipe loads. You are still logged in | [ ] Pass [ ] Fail |
| 72 | Close the app fully, open it again | Still logged in, with the same approved plan | [ ] Pass [ ] Fail |

### Log out and log in again

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 73 | Open the **Profile** tab | "Signed in as +91 90000 00101" and **Log out** | [ ] Pass [ ] Fail |
| 74 | Tap **Log out** | The goals screen, logged out, with no goals picked | [ ] Pass [ ] Fail |
| 75 | Pick **Build muscle**, tap **Continue**, log in again with **90000 00101** | The same approved plan. No About you questions again | [ ] Pass [ ] Fail |
| 76 | Open **Profile**, tap **Log out**. User A is finished | The goals screen | [ ] Pass [ ] Fail |

## 3. User B: Jain, wants to lose weight

> **You are now: User B.** Phone **90000 00102**. You must be logged out from user A.

### Login with the API stopped

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 77 | Pick **Lose weight**, tap **Continue**, type **90000 00102**. Stop the API (`Ctrl+C` in its terminal), then tap **Send code** | "Cannot reach the server. Check your connection and try again." | [ ] Pass [ ] Fail |
| 78 | Start the API again (`npm run dev:api`), tap **Send code**, **Fill code**, **Verify and continue** | "Tell us a little about you" opens. It is empty, with nothing from user A | [ ] Pass [ ] Fail |

### About you

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 79 | Pick **Female**, age **34**, tap **Continue**. Set **160 cm** and **72 kg**, tap **Continue** | "How active is your week?" opens | [ ] Pass [ ] Fail |
| 80 | Pick **Lightly active** and **2** workout days, tap **Continue** | "What do you eat?" opens | [ ] Pass [ ] Fail |
| 81 | Close the app fully, open it again | "What do you eat?" opens again. You do not start from the beginning | [ ] Pass [ ] Fail |
| 82 | Pick **Jain**, **Gujarati**, **Home-style**, tap **Continue**. Keep the budget, tap **Continue** | "Do any of these apply to you?" opens | [ ] Pass [ ] Fail |
| 83 | Tap **No, none of these**, tick the box, tap **Finish** | The Plan tab opens with "No plan yet". You do not see user A's plan | [ ] Pass [ ] Fail |

### Jain meal plan

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 84 | Double tap **Build my week** fast | One draft plan, no error | [ ] Pass [ ] Fail |
| 85 | Check the meals of all 7 days. Tap some to see the ingredients | Jain only: no egg, meat or fish, and no onion, garlic, potato, carrot or other root vegetables | [ ] Pass [ ] Fail |
| 86 | Tap the swap arrows of a meal. Stop the API, then tap **Swap this meal** | A clear message and **Try again** in the sheet. The meal is not changed | [ ] Pass [ ] Fail |
| 87 | Start the API again, tap **Try again** | The meal is swapped once | [ ] Pass [ ] Fail |
| 88 | Open **Profile**, tap **Log out**. User B is finished | The goals screen | [ ] Pass [ ] Fail |

## 4. User C: allergic to milk

> **You are now: User C.** Phone **90000 00103**. You must be logged out from user B.

### Milk allergy

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 89 | Pick **Eat healthy**, tap **Continue**, log in with **90000 00103** | "Tell us a little about you" opens | [ ] Pass [ ] Fail |
| 90 | Pick **Male**, age **30**, **170 cm**, **68 kg**, **Lightly active**, **2** workout days | "What do you eat?" opens | [ ] Pass [ ] Fail |
| 91 | Pick **Veg**, **Pan-Indian**, **Mixed**, and the allergy **Milk**. Tap **Continue**. Keep the budget, tap **Continue** | "Do any of these apply to you?" opens | [ ] Pass [ ] Fail |
| 92 | Tap **No, none of these**, tick the box, tap **Finish** | The Plan tab opens with "No plan yet" | [ ] Pass [ ] Fail |
| 93 | Tap **Build my week**. Check the meals of all 7 days. Tap some to see the ingredients | No milk, curd, paneer, ghee, butter, lassi or whey | [ ] Pass [ ] Fail |
| 94 | Open **Profile**, tap **Log out**. User C is finished | The goals screen | [ ] Pass [ ] Fail |

## 5. User D: has a health condition

> **You are now: User D.** Phone **90000 00104**. You must be logged out from user C. This user must **not** get a meal plan.

### Doctor message

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 95 | Pick **Lose weight**, tap **Continue**, log in with **90000 00104** | "Tell us a little about you" opens | [ ] Pass [ ] Fail |
| 96 | Pick **Female**, age **40**, **158 cm**, **70 kg**, **Mostly sitting**, **0** workout days | "What do you eat?" opens | [ ] Pass [ ] Fail |
| 97 | Pick **Veg**, **Pan-Indian**, **Mixed**, tap **Continue**. Keep the budget, tap **Continue** | "Do any of these apply to you?" opens. Pregnancy is in the list, because user D is female | [ ] Pass [ ] Fail |
| 98 | Tap **Yes, one or more** | "Let's check with your doctor first". No plan | [ ] Pass [ ] Fail |
| 99 | Close the app and open it again | The doctor message again. Still no plan | [ ] Pass [ ] Fail |
| 100 | Tap **Change my answers** | The health check opens again | [ ] Pass [ ] Fail |
| 101 | Tap **Yes, one or more** again, then **Log out**. User D is finished | The doctor message, then the goals screen | [ ] Pass [ ] Fail |

## 6. Swiggy cart (only the owner)

> **You are now: User A again.** Phone **90000 00101**. This uses your real Swiggy account. Never place an order or pay.

### Fill the cart

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 102 | Log in as user A. Open **Grocery**, tap **Fill my Swiggy cart**, then **Continue to Swiggy**, and log in to Swiggy | You come back to Eat2Goal, connected | [ ] Pass [ ] Fail |
| 103 | Pick an address, tap **Check prices** | Items with prices, and "Items total on Instamart" | [ ] Pass [ ] Fail |
| 104 | Tap **Fill cart with ... items** | "Fill your Swiggy cart?" with **Yes, fill my cart** and **Not now**. Nothing is added before you say yes | [ ] Pass [ ] Fail |
| 105 | Tap **Yes, fill my cart** | The items are in your Swiggy cart. Nothing is ordered | [ ] Pass [ ] Fail |
| 106 | **Profile**, **Disconnect Swiggy**, **Disconnect** | "Not connected. Connect from your grocery list." | [ ] Pass [ ] Fail |

## 7. Web admin tests

Log in at http://localhost:5173/login with an admin user, then open http://localhost:5173/admin.
Change only items named "UI Test ...". Editing a recipe turns it back into a draft, so never edit a real one here.
**Delete** on the Foods page has no "Are you sure?" question. Do not tap it.

> **You are now: the admin**, in Chrome on your computer.

### Admin pages

| No. | What to tap or do | What you should see | Result |
|---|---|---|---|
| 107 | Open `/admin` while logged out | The login page, not the admin pages | [ ] Pass [ ] Fail |
| 108 | Open `/admin` as a normal user | You are sent away from the admin pages | [ ] Pass [ ] Fail |
| 109 | Open `/admin` as an admin | "Eat2Goal admin" with **Foods**, **Recipes** and **Grocery items** | [ ] Pass [ ] Fail |
| 110 | **Foods**: type in "Search foods by name" | The list shows only matching foods | [ ] Pass [ ] Fail |
| 111 | **Foods**: send the "Add a food" form empty | It is not saved | [ ] Pass [ ] Fail |
| 112 | **Foods**: add "UI Test Food" with made-up numbers | It is in the list | [ ] Pass [ ] Fail |
| 113 | **Recipes**: add "UI Test Recipe" using "UI Test Food" | It is in the list as **draft** | [ ] Pass [ ] Fail |
| 114 | Open it, tap **Edit**, change the cooking time, save | "Saved. The recipe is back in draft for review." | [ ] Pass [ ] Fail |
| 115 | Tap **Edit**, save with no change | "Nothing changed, so nothing was saved." | [ ] Pass [ ] Fail |
| 116 | Tap **Approve** | The status is **approved** | [ ] Pass [ ] Fail |
| 117 | Tap **Retire** right after | The status is **retired**, so it cannot enter a plan | [ ] Pass [ ] Fail |
| 118 | **Grocery items**: add "UI Test Pack" linked to "UI Test Food" | It is in the list | [ ] Pass [ ] Fail |

## 8. Not built yet (do not test)

- Progress tab, weigh-ins and the weekly loop
- Editing your answers, settings or deleting your data from Profile
- "I like / I avoid" foods
- Google login button in the mobile app
- AI helper and AI reasons for meals
- Your own goal in your own words, in the mobile app
- Diabetes, cholesterol and PCOS plans (they show "Coming soon")
- Real SMS codes, and subscriptions or payments to Eat2Goal
- Web app: the Plan, Grocery and Progress pages are not finished. Use the mobile app for these

## 9. Bugs found

How serious: **High** = stops the user, is unsafe or shows wrong data. **Medium** = confusing, but there is a way around. **Low** = small or only looks wrong.

| No. | Screen | Steps | Expected | Actual | How serious |
|---|---|---|---|---|---|
| 1 | Goals | Open the goals screen on the Pixel 5 emulator | Text fits inside each card | On the Eat healthy card, the last word of "Balanced everyday meals" runs out of the card's bottom edge | Low |
| 2 | Goals | Look at the locked cards | Words are not cut in the middle | "Diabetes-friendly" breaks as "Diabetes-frien / dly" | Low |
