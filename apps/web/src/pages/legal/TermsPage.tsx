import { healthConditionsFor } from '@eat2goal/shared';
import { LegalLayout, LegalList, LegalSection, PageLink } from './LegalLayout';

/** Public. */
export function TermsPage() {
  return (
    <LegalLayout title="Terms" intro="The rules for using Eat2Goal. By using it, you agree to them." other="privacy">
      <LegalSection title="Who can use it">
        <p>You must be 18 or older. Please give true answers: your plan is calculated from them.</p>
      </LegalSection>

      <LegalSection title="Not medical advice">
        <p>
          Eat2Goal gives general wellness information. It is not medical advice, and it does not replace a doctor or a dietitian. Calories, nutrients and targets are estimates, and we do not
          promise a result.
        </p>
        <p>Talk to a doctor before you change your diet if you have a health condition or take medicine. We do not make plans for people with any of these:</p>
        <LegalList rows={healthConditionsFor(null).map((condition) => condition.label)} />
        <p>Stop and see a doctor if you feel unwell.</p>
      </LegalSection>

      <LegalSection title="Allergies">
        <p>
          We use your allergy answers to choose dishes, but our food data can have mistakes, and makers can change what is in a pack. Always check the allergens on the pack before you cook or
          eat. With a serious allergy, ask your doctor first.
        </p>
      </LegalSection>

      <LegalSection title="Prices">
        <p>Prices, costs and budgets in Eat2Goal are estimates. The price in the shop or its app is the one you pay.</p>
      </LegalSection>

      <LegalSection title="Swiggy and other shops">
        <LegalList
          rows={[
            'Connecting Swiggy is your choice. We add items to your Swiggy cart only after you confirm.',
            'An order is between you and Swiggy. Swiggy is responsible for products, prices, delivery, payment and refunds, and its own terms apply.',
            'Check the items, the address and the total before you order.',
            'Blinkit, Zepto and BigBasket open in their own app or website, with their own terms.',
          ]}
        />
      </LegalSection>

      <LegalSection title="Your account">
        <p>
          Keep your login to yourself, and do not misuse the service. You can stop at any time and <PageLink to="/delete-account">delete your account</PageLink>.
        </p>
      </LegalSection>

      <LegalSection title="Changes">
        <p>We can change Eat2Goal and these terms. We then change this page and the date at the top.</p>
      </LegalSection>
    </LegalLayout>
  );
}
