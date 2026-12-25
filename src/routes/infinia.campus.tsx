import {redirectDocument} from 'react-router';
// Browsers inherit #block-N from existing printed QR codes across HTTP redirects.
export function loader(){return redirectDocument('/infinia?map=1',301)}
