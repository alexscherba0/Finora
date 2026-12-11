import { useId, useState, type ComponentProps, type FormEvent } from 'react';
import { Eye, EyeOff, LockKeyhole, WalletCards } from 'lucide-react';
import { errorMessage, type FinoraApi } from './api';
import { IconButton } from './ui';

export function Brand({ home }: { home?: boolean }) {
  const mark = <><span className="brand-icon"><WalletCards aria-hidden="true" size={21} /></span><span>finora<span className="brand-dot" aria-hidden="true">.</span></span></>;
  return home ? <a className="brand" href="#home" aria-label="Finora — главная">{mark}</a> : <span className="brand">{mark}</span>;
}

function PasswordField({ label, ...input }: ComponentProps<'input'> & { label: string }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return <div className="input-field">
    <label htmlFor={id}>{label}</label>
    <div className="password-control">
      <input {...input} id={id} type={visible ? 'text' : 'password'} required />
      <IconButton aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
        aria-controls={id} onClick={() => setVisible(!visible)}><Icon size={19} aria-hidden="true" /></IconButton>
    </div>
  </div>;
}

export function Login({ api, onLogin, notice }: { api: FinoraApi; onLogin: (username: string) => void; notice: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setError('');
    setBusy(true);
    try {
      const { username } = await api.login(String(data.get('username')).trim(), String(data.get('password')));
      onLogin(username);
    } catch (failure) {
      setError(errorMessage(failure, 'Не удалось выполнить вход. Попробуйте ещё раз.', 'Неверный логин или пароль.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-screen">
      <div className="login-card">
        <Brand />
        <form className="panel form-panel login-form" onSubmit={submit} aria-busy={busy}>
          <div className="login-intro"><h1>Вход в аккаунт</h1><p>Откройте свои счета и операции.</p></div>
          {notice && <p className="form-notice" role="status">{notice}</p>}
          <label>Логин<input name="username" autoComplete="username" autoCapitalize="none" maxLength={64} required /></label>
          <PasswordField label="Пароль" name="password" autoComplete="current-password" />
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button primary" disabled={busy}>{busy ? 'Вход…' : 'Войти'}</button>
        </form>
      </div>
    </main>
  );
}

export function PasswordForm({ api, onChanged }: { api: FinoraApi; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const newPassword = String(data.get('newPassword'));
    if (newPassword !== data.get('confirmation')) {
      setError('Новый пароль и подтверждение не совпадают.');
      return;
    }
    if ([...newPassword].length < 12) {
      setError('В новом пароле должно быть не меньше 12 символов.');
      return;
    }
    if (new TextEncoder().encode(newPassword).length > 72) {
      setError('Пароль слишком длинный. Используйте более короткий пароль.');
      return;
    }

    setError('');
    setBusy(true);
    try {
      await api.changePassword(String(data.get('currentPassword')), newPassword);
      onChanged();
    } catch (failure) {
      setError(errorMessage(failure, 'Не удалось изменить пароль. Проверьте текущий пароль и попробуйте ещё раз.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel form-panel" onSubmit={submit}>
      <h2><LockKeyhole size={19} aria-hidden="true" /> Смена пароля</h2>
      <label>Текущий пароль<input name="currentPassword" type="password" autoComplete="current-password" required /></label>
      <label>Новый пароль<input name="newPassword" type="password" autoComplete="new-password" minLength={12} aria-describedby="password-hint" required />
        <small id="password-hint">От 12 символов.</small>
      </label>
      <label>Повторите новый пароль<input name="confirmation" type="password" autoComplete="new-password" minLength={12} required /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button primary" disabled={busy}>{busy ? 'Сохранение…' : 'Изменить пароль'}</button>
    </form>
  );
}
