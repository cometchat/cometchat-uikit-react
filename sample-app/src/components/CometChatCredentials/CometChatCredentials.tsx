import { useState } from 'react';
import { useLocale } from '@cometchat/chat-uikit-react';
import cometChatLogoAsset from '../../assets/cometchat_logo.svg';
import cometChatLogoDarkAsset from '../../assets/cometchat_logo_dark.svg';
import usIconAsset from '../../assets/us-icon.svg';
import euIconAsset from '../../assets/eu-icon.svg';
import inIconAsset from '../../assets/in-icon.svg';
import './CometChatCredentials.css';
import { assetUrl } from '../../utils/assetUrl';

const cometChatLogo = assetUrl(cometChatLogoAsset);
const cometChatLogoDark = assetUrl(cometChatLogoDarkAsset);
const usIcon = assetUrl(usIconAsset);
const euIcon = assetUrl(euIconAsset);
const inIcon = assetUrl(inIconAsset);

interface CometChatCredentialsProps {
  onCredentialsSaved: () => void;
}

const CometChatCredentials = ({ onCredentialsSaved }: CometChatCredentialsProps) => {
  const { getLocalizedString } = useLocale();
  const isDarkMode = document.querySelector('[data-theme="dark"]') ? true : false;

  const [region, setRegion] = useState(localStorage.getItem('region') || 'us');
  const [appId, setAppId] = useState(localStorage.getItem('appId') ?? '');
  const [authKey, setAuthKey] = useState(localStorage.getItem('authKey') ?? '');

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (!appId.trim() || !authKey.trim()) {
      return;
    }

    localStorage.setItem('region', region);
    localStorage.setItem('appId', appId.trim());
    localStorage.setItem('authKey', authKey.trim());

    onCredentialsSaved();
  }

  return (
    <div className="cometchat-credentials__page">
      <div className="cometchat-credentials__logo">
        {isDarkMode ? (
          <img src={cometChatLogoDark} alt="CometChat" />
        ) : (
          <img src={cometChatLogo} alt="CometChat" />
        )}
      </div>
      <div className="cometchat-credentials__container">
        <div className="cometchat-credentials__header">
          <div className="cometchat-credentials__title">{getLocalizedString('app_credentials')}</div>
        </div>
        <form onSubmit={handleSubmit} className="cometchat-credentials__form">
          <div className="cometchat-credentials__form-group">
            <div className="cometchat-credentials__form-label">{getLocalizedString('region')}</div>
            <div className="cometchat-credentials__region-wrapper">
              <div
                onClick={() => setRegion('us')}
                className={`cometchat-credentials__region ${
                  region === 'us' ? 'cometchat-credentials__region-selected' : ''
                }`}
              >
                <img src={usIcon} alt="" />
                <div className="cometchat-credentials__region-text">US</div>
              </div>
              <div
                onClick={() => setRegion('eu')}
                className={`cometchat-credentials__region ${
                  region === 'eu' ? 'cometchat-credentials__region-selected' : ''
                }`}
              >
                <img src={euIcon} alt="" />
                <div className="cometchat-credentials__region-text">EU</div>
              </div>
              <div
                onClick={() => setRegion('in')}
                className={`cometchat-credentials__region ${
                  region === 'in' ? 'cometchat-credentials__region-selected' : ''
                }`}
              >
                <img src={inIcon} alt="" />
                <div className="cometchat-credentials__region-text">IN</div>
              </div>
            </div>
          </div>

          <div className="cometchat-credentials__form-group">
            <label className="cometchat-credentials__form-label" htmlFor="appId-input">
              {getLocalizedString('app_id')}
            </label>
            <input
              id="appId-input"
              className="cometchat-credentials__form-input"
              type="text"
              placeholder={getLocalizedString('enter_app_id')}
              value={appId}
              onChange={(e) => setAppId(e.target.value)}
              required
            />
          </div>

          <div className="cometchat-credentials__form-group">
            <label className="cometchat-credentials__form-label" htmlFor="authKey-input">
              {getLocalizedString('auth_keys')}
            </label>
            <input
              id="authKey-input"
              className="cometchat-credentials__form-input"
              type="text"
              placeholder={getLocalizedString('enter_auth_key')}
              value={authKey}
              onChange={(e) => setAuthKey(e.target.value)}
              required
            />
          </div>

          <button className="cometchat-credentials__button" type="submit">
            {getLocalizedString('continue')}
          </button>
        </form>
      </div>
    </div>
  );
};

export default CometChatCredentials;
