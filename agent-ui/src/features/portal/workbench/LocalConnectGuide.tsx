import { useState } from 'react';
import { Button } from 'antd';
import { ArrowRight, Check, Download, Folder, LoaderCircle, MousePointer2, Package } from 'lucide-react';
import { usePortalI18n } from '../i18n';
import { clientInstallerUrl, LocalBridgeDownloads, startDownload, type ConnectTarget } from './LocalWorkspace';
import './local-connect-guide.css';

function systemName(url: string): string {
  return url.endsWith('.exe') ? 'Windows' : url.endsWith('.dmg') ? 'Mac' : 'Linux';
}

/** Pictures of what appears outside this page: the browser's download list, system warnings and the folder picker. */
function PictureButton({ children, quiet, pointer }: { children: string; quiet?: boolean; pointer?: 'first' | 'second' }) {
  return <b className={`connect-art-button${quiet ? ' is-quiet' : ''}`}>{children}{pointer ? <MousePointer2 className={`connect-art-pointer${pointer === 'second' ? ' is-second' : ''}`} size={18} /> : null}</b>;
}
function DownloadedFile({ pointer }: { pointer: boolean }) {
  const { t } = usePortalI18n();
  return <div className="connect-art-window" aria-hidden="true">
    <div className="connect-art-bar">{t('connectGuide.artDownloads')}</div>
    <div className="connect-art-row is-target"><Package size={20} /><span>{t('connectGuide.artInstaller')}</span><PictureButton pointer={pointer ? 'first' : undefined}>{t('connectGuide.artOpenFile')}</PictureButton></div>
  </div>;
}
/** The installers have no publisher certificate yet, so both systems stop them once and need an extra click. */
function InstallerPicture({ system, downloaded }: { system: string; downloaded: boolean }) {
  const { t } = usePortalI18n();
  if (!downloaded || system === 'Linux') return <div className="connect-art"><DownloadedFile pointer={downloaded} /></div>;
  const mac = system === 'Mac';
  return <ol className="connect-art is-steps">
    <li className="is-wide">{mac
      ? <div className="connect-art-window connect-art-drag" aria-hidden="true"><Package size={26} /><ArrowRight size={16} /><Folder size={26} /><span>{t('connectGuide.artApplications')}</span></div>
      : <DownloadedFile pointer />}
      <p>{t(mac ? 'connectGuide.macDrag' : 'connectGuide.winOpen')}</p></li>
    <li><div className="connect-art-window" aria-hidden="true">
      <div className="connect-art-prompt">{t(mac ? 'connectGuide.macWarning' : 'connectGuide.winWarning')}</div>
      {mac ? <div className="connect-art-actions"><PictureButton quiet>{t('connectGuide.macTrash')}</PictureButton><PictureButton pointer="first">{t('connectGuide.macDone')}</PictureButton></div>
        : <span className="connect-art-link">{t('connectGuide.winMore')}<MousePointer2 className="connect-art-pointer" size={18} /></span>}
    </div><p>{t(mac ? 'connectGuide.macDoneCaption' : 'connectGuide.winMoreCaption')}</p></li>
    <li><div className="connect-art-window" aria-hidden="true">
      <div className="connect-art-prompt">{t(mac ? 'connectGuide.macPrivacy' : 'connectGuide.winWarning')}</div>
      <div className="connect-art-actions"><PictureButton pointer="second">{t(mac ? 'connectGuide.macOpenAnyway' : 'connectGuide.winRunAnyway')}</PictureButton>{mac ? null : <PictureButton quiet>{t('connectGuide.winDontRun')}</PictureButton>}</div>
    </div><p>{t(mac ? 'connectGuide.macOpenAnywayCaption' : 'connectGuide.winRunAnywayCaption')}</p></li>
  </ol>;
}
function ChoosePicture({ target }: { target: ConnectTarget | null }) {
  const { t } = usePortalI18n();
  return <div className="connect-art is-pair">
    <figure>
      <div className="connect-art-window" aria-hidden="true">
        <div className="connect-art-prompt">{t('connectGuide.artPrompt')}</div>
        <div className="connect-art-actions"><b className="connect-art-button is-quiet">{t('connectGuide.artCancel')}</b><b className="connect-art-button">{t('connectGuide.artAllow')}<MousePointer2 className="connect-art-pointer" size={18} /></b></div>
      </div>
      <figcaption>{t('connectGuide.captionAllow')}</figcaption>
    </figure>
    <figure>
      <div className="connect-art-window" aria-hidden="true">
        <div className="connect-art-bar">{t('connectGuide.artPicker')}</div>
        <div className="connect-art-row"><Folder size={16} /><span>{t('connectGuide.artOtherFolder')}</span></div>
        <div className="connect-art-row is-target"><Folder size={16} /><span>{target?.folder ? target.name : t('connectGuide.artYourFolder')}</span></div>
        <div className="connect-art-actions"><b className="connect-art-button">{t('connectGuide.artUseFolder')}<MousePointer2 className="connect-art-pointer is-second" size={18} /></b></div>
      </div>
      <figcaption>{t('connectGuide.captionPick')}</figcaption>
    </figure>
  </div>;
}

export function LocalConnectGuide({ target, installed, waiting, busy, onOpen, onPairingCode }: {
  target: ConnectTarget | null; installed: boolean; waiting: boolean; busy: boolean; onOpen(): void; onPairingCode(): void;
}) {
  const { t } = usePortalI18n();
  const [step, setStep] = useState<'install' | 'choose'>(installed ? 'choose' : 'install');
  const [downloaded, setDownloaded] = useState(false);
  const installer = clientInstallerUrl();
  const system = installer ? systemName(installer) : 'Linux';
  const download = () => { if (installer) { startDownload(installer); setDownloaded(true); } };
  const choosing = step === 'choose';
  return <div className="connect-guide">
    <ol className="connect-steps" aria-label={t('connectGuide.steps')}>
      <li className={choosing ? 'is-done' : 'is-current'} aria-current={choosing ? undefined : 'step'}><button type="button" onClick={() => setStep('install')}><i>{choosing ? <Check size={13} /> : 1}</i>{t('connectGuide.stepInstall')}</button></li>
      <li className={choosing ? 'is-current' : ''} aria-current={choosing ? 'step' : undefined}><button type="button" onClick={() => setStep('choose')}><i>2</i>{t('connectGuide.stepChoose')}</button></li>
      <li><span><i>3</i>{t('connectGuide.stepSend')}</span></li>
    </ol>
    {choosing ? <>
      <ChoosePicture target={target} />
      <h3>{waiting ? <LoaderCircle className="local-spinner" size={18} aria-hidden="true" /> : null}{waiting ? t('localWorkspace.waitingTitle') : target ? t(target.folder ? 'connectGuide.chooseFolderTitle' : 'connectGuide.chooseFileTitle', { name: target.name }) : t('connectGuide.chooseTitle')}</h3>
      <p>{t(waiting ? 'connectGuide.waitingHelp' : 'connectGuide.chooseHelp')}</p>
      <Button block type={waiting ? 'default' : 'primary'} size="large" loading={busy} onClick={onOpen}>{waiting ? t('localWorkspace.reopenApp') : t('localWorkspace.openAndChoose')}</Button>
      <div className="connect-guide-links">
        <button type="button" className="local-text-button" onClick={() => setStep('install')}>{t('connectGuide.noResponse')}</button>
        <button type="button" className="local-text-button" onClick={onPairingCode}>{t('localWorkspace.pairingCode')}</button>
      </div>
    </> : <>
      <InstallerPicture system={system} downloaded={downloaded} />
      <h3>{t(downloaded ? 'connectGuide.runTitle' : 'connectGuide.installTitle')}</h3>
      <p>{t(!downloaded ? 'connectGuide.installHelp' : system === 'Linux' ? 'connectGuide.runHelp' : 'connectGuide.runHelpBlocked')}</p>
      {installer && !downloaded ? <Button block type="primary" size="large" icon={<Download size={16} />} onClick={download}>{t('connectGuide.downloadFor', { system })}</Button> : null}
      <Button block type={downloaded ? 'primary' : 'default'} size="large" onClick={() => setStep('choose')}>{t(downloaded ? 'connectGuide.installedNext' : 'connectGuide.alreadyInstalled')}</Button>
      {downloaded ? <button type="button" className="local-text-button" onClick={download}>{t('connectGuide.downloadAgain')}</button> : null}
      <LocalBridgeDownloads compact />
    </>}
  </div>;
}
